#define ONNX_IMPORT(name) __attribute__((import_module("cvval_onnx"), import_name(name)))

extern "C" {
ONNX_IMPORT("run") int onnx_run(int model, const float* input, int count);
ONNX_IMPORT("read") int onnx_read(int model, int output, float* target, int capacity);
}

namespace {
constexpr int input_sides[] = {224, 256};
// Fits the largest input (256x256x3) and output (64x64x39).
alignas(16) float scratch[256 * 256 * 3];
}  // namespace

extern "C" {
float* graph_scratch() { return scratch; }

int graph_run(int index) {
    const int side = input_sides[index];
    return onnx_run(index, scratch, side * side * 3);
}

int graph_read(int index, int output) {
    return onnx_read(index, output, scratch, sizeof scratch / sizeof *scratch);
}

void graph_dispose() {}
}
