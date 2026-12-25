#include <cstdlib>
#include <cstring>

// Pre- and post-processing shared by the WebGL and ONNX engines. The matching
// executor provides the graph_* functions.
#ifndef CVVAL_POSE_ONNX
#include "pose-webgl-graph.h"
#endif
#include "pose-webgl-detector.h"
#include "pose-webgl-smoothing.h"

#define EXPORT(name) __attribute__((export_name(name)))

extern "C" {
float* graph_scratch();
int graph_init(int index, int slot, int length);
int graph_run(int index);
int graph_read(int index, int output);
void graph_dispose();
}

namespace {
using namespace cvval::pose_webgl;

#ifndef CVVAL_POSE_ONNX
constexpr int atlas_bytes(TextureSize size) { return size.width * size.height * 16; }
constexpr int graph_atlas_bytes(const Graph& graph) {
    int bytes = 0;
    for (int i = 0; i < graph.atlas_count; ++i) bytes += atlas_bytes(graph.atlas_sizes[i]);
    return bytes;
}
constexpr int detector_bytes = graph_atlas_bytes(detector);
constexpr int landmark_bytes = graph_atlas_bytes(landmarks);
static_assert(detector_bytes + landmark_bytes <= 64 * 1024 * 1024);
constexpr int heatmap_output = 3;
constexpr int world_output = 4;
#else
// The ONNX landmark model omits the unused segmentation output.
constexpr int heatmap_output = 2;
constexpr int world_output = 3;
#endif
constexpr int landmark_side = 256;

bool initialized;
Roi next_roi{};
int frame_width, frame_height;
double last_time = -1;
float boxes[detector_anchors * 12];
float coordinates[195];
float heatmap[64 * 64 * 39];
float joints[33][7];
PoseSmoothing smoothing;

template <size_t Count>
bool read_tensor(int graph, int output, float (&target)[Count]) {
    if (graph_read(graph, output) != Count) return false;
    std::memcpy(target, graph_scratch(), sizeof target);
    return true;
}

#ifndef CVVAL_POSE_ONNX
bool upload_atlases(int index, const Graph& graph, const char* data) {
    for (int slot = 0; slot < graph.atlas_count; ++slot) {
        const int size = atlas_bytes(graph.atlas_sizes[slot]);
        std::memcpy(graph_scratch(), data, size);
        if (graph_init(index, slot, size)) return false;
        data += size;
    }
    return true;
}
#endif

void reset() {
    next_roi = {};
    frame_width = frame_height = 0;
    last_time = -1;
    smoothing.reset();
}
}  // namespace

extern "C" {
EXPORT("pose_alloc") void* pose_alloc(size_t size) {
    return size > 0 && size <= 64 * 1024 * 1024 ? std::malloc(size) : nullptr;
}

EXPORT("pose_free") void pose_free(void* pointer) { std::free(pointer); }

EXPORT("pose_dispose") int pose_dispose() {
    graph_dispose();
    initialized = false;
    reset();
    return 0;
}

EXPORT("pose_init") int pose_init(const char* data, size_t length) {
#ifdef CVVAL_POSE_ONNX
    // The host has already loaded the ONNX models.
    if (!data || !length) return -1;
    pose_dispose();
#else
    if (!data || length != detector_bytes + landmark_bytes) return -1;
    pose_dispose();
    if (!upload_atlases(0, detector, data) ||
        !upload_atlases(1, landmarks, data + detector_bytes)) {
        pose_dispose();
        return -1;
    }
#endif
    initialized = true;
    return 0;
}

EXPORT("pose_reset") int pose_reset() {
    reset();
    return initialized ? 0 : -1;
}

EXPORT("pose_output") const float* pose_output() { return &joints[0][0]; }

EXPORT("pose_process") int pose_process(const uint8_t* rgb, size_t length,
                                        int width, int height, double timestamp) {
    if (!initialized || !rgb || width < 1 || width > 4096 || height < 1 || height > 4096 ||
        length != size_t(width) * height * 3 || !std::isfinite(timestamp) ||
        timestamp < 0 || timestamp > 9e12 || timestamp <= last_time) return -1;
    last_time = timestamp;
    const bool same_size = width == frame_width && height == frame_height;
    if (!same_size) smoothing.reset();
    Roi roi = same_size ? next_roi : Roi{};
    next_roi = {};
    frame_width = width;
    frame_height = height;
    if (!(roi.size > 0)) {
        const Roi frame{width / 2.0, height / 2.0, double(std::max(width, height)), 0};
        crop_rgb(rgb, width, height, frame, detector_side, true, graph_scratch());
        if (graph_run(0) || !read_tensor(0, 0, boxes) || graph_read(0, 1) != detector_anchors) return -1;
        if (!detect_roi(boxes, graph_scratch(), frame, roi)) {
            smoothing.reset();
            return 1;
        }
    }

    crop_rgb(rgb, width, height, roi, landmark_side, false, graph_scratch());
    if (graph_run(1) || graph_read(1, 1) != 1) return -1;
    if (!(graph_scratch()[0] >= 0.5f)) {
        smoothing.reset();
        return 1;
    }
    if (!read_tensor(1, 0, coordinates) || !read_tensor(1, heatmap_output, heatmap) ||
        graph_read(1, world_output) != 39 * 3) return -1;
    Point alignment[2];
    project_pose(coordinates, heatmap, graph_scratch(), roi, width, height, joints, alignment);
    alignment_to_roi(alignment[0], alignment[1], next_roi);
    smoothing.apply(joints, timestamp, next_roi.size, width, height);
    return 0;
}
}
