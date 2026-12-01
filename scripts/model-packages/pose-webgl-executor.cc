#include "pose-webgl-graph.h"

#define GL_IMPORT(name) __attribute__((import_module("cvval_webgl2"), import_name(name)))
#define EXPORT(name) __attribute__((export_name(name)))

extern "C" {
GL_IMPORT("create") int gl_create(int width, int height);
GL_IMPORT("upload") int gl_upload(int handle, const float* data);
GL_IMPORT("run") int gl_run(const char* shader, int length, const int* inputs, int count, int output);
GL_IMPORT("download") int gl_download(int handle, float* data);
GL_IMPORT("release") int gl_release(int handle);
}

namespace {
using namespace cvval::pose_webgl;
constexpr int graph_count = 2;
constexpr const Graph* graphs[] = {&detector, &landmarks};
constexpr int tensor_slots = detector.tensor_slots > landmarks.tensor_slots
    ? detector.tensor_slots : landmarks.tensor_slots;

struct State {
    int atlases[8];
    int outputs[5];
};

State states[graph_count]{};
alignas(16) float scratch[1024 * 1024 * 4];
int tensors[tensor_slots]{};

bool valid(int index) { return index >= 0 && index < graph_count; }

void release(int& handle) {
    if (handle > 0) gl_release(handle);
    handle = 0;
}

int create(TextureSize size) { return gl_create(size.width, size.height); }

int shader_length(const char* source) {
    int length = 0;
    while (source[length]) ++length;
    return length;
}

bool run_step(const Step& step, const State& state) {
    int inputs[8];
    for (int i = 0; i < step.input_count; ++i) {
        const int id = step.inputs[i];
        inputs[i] = id < 0 ? state.atlases[-1 - id] : tensors[id];
    }
    int& output = tensors[step.output];
    output = create(step.size);
    if (output <= 0 || gl_run(step.shader, shader_length(step.shader), inputs, step.input_count, output)) {
        return false;
    }
    for (int i = 0; i < step.release_count; ++i) release(tensors[step.release[i]]);
    return true;
}

void clear_outputs(int index) {
    for (int& output : states[index].outputs) release(output);
}
}  // namespace

extern "C" {
EXPORT("graph_scratch") float* graph_scratch() { return scratch; }

EXPORT("graph_init") int graph_init(int index, int slot, int byte_length) {
    if (!valid(index) || slot < 0 || slot >= graphs[index]->atlas_count) return -1;
    const auto size = graphs[index]->atlas_sizes[slot];
    if (byte_length != size.width * size.height * 16) return -1;
    auto& state = states[index];
    const int atlas = create(size);
    if (atlas <= 0) return -1;
    if (gl_upload(atlas, scratch)) {
        gl_release(atlas);
        return -1;
    }
    clear_outputs(index);
    release(state.atlases[slot]);
    state.atlases[slot] = atlas;
    return 0;
}

EXPORT("graph_run") int graph_run(int index) {
    if (!valid(index)) return -1;
    const auto& graph = *graphs[index];
    auto& state = states[index];
    clear_outputs(index);
    for (int i = 0; i < graph.atlas_count; ++i) if (!state.atlases[i]) return -1;
    int& input = tensors[graph.input];
    input = create(graph.input_size);
    bool ok = input > 0 && gl_upload(input, scratch) == 0;
    for (int i = 0; ok && i < graph.step_count; ++i) ok = run_step(graph.steps[i], state);
    if (ok) {
        for (int i = 0; i < graph.output_count; ++i) {
            int& output = tensors[graph.outputs[i].id];
            state.outputs[i] = output;
            output = 0;
        }
    }
    for (int& handle : tensors) release(handle);
    return ok ? 0 : -1;
}

EXPORT("graph_read") int graph_read(int index, int output) {
    if (!valid(index) || output < 0 || output >= graphs[index]->output_count) return -1;
    const int handle = states[index].outputs[output];
    if (handle <= 0 || gl_download(handle, scratch)) return -1;
    return graphs[index]->outputs[output].length;
}

EXPORT("graph_dispose") void graph_dispose() {
    for (int index = 0; index < graph_count; ++index) {
        clear_outputs(index);
        for (int& atlas : states[index].atlases) release(atlas);
    }
}
}
