#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>
#include <utility>

#include <emscripten/emscripten.h>

#include "mediapipe/framework/formats/image.h"
#include "mediapipe/framework/formats/image_frame.h"
#include "mediapipe/tasks/cc/vision/pose_landmarker/pose_landmarker.h"

namespace {
namespace pose = mediapipe::tasks::vision::pose_landmarker;
constexpr int kLandmarks = 33;
std::string model;
std::unique_ptr<pose::PoseLandmarker> detector;
std::array<float, kLandmarks * 7> output;

bool CloseDetector() {
  if (!detector) return true;
  const auto status = detector->Close();
  detector.reset();
  return status.ok();
}
}  // namespace

extern "C" {
EMSCRIPTEN_KEEPALIVE void* pose_alloc(std::size_t size) { return std::malloc(size); }
EMSCRIPTEN_KEEPALIVE void pose_free(void* pointer) { std::free(pointer); }

EMSCRIPTEN_KEEPALIVE int pose_reset() {
  if (model.empty() || !CloseDetector()) return -1;
  auto options = std::make_unique<pose::PoseLandmarkerOptions>();
  options->base_options.model_asset_buffer = std::make_unique<std::string>(model);
#ifdef CVVAL_POSE_GPU
  options->base_options.delegate = mediapipe::tasks::core::BaseOptions::GPU;
#endif
  options->running_mode = mediapipe::tasks::vision::core::RunningMode::VIDEO;
  options->min_pose_detection_confidence = 0.3f;
  options->min_tracking_confidence = 0.3f;
  auto result = pose::PoseLandmarker::Create(std::move(options));
  if (!result.ok()) return -1;
  detector = std::move(*result);
  return 0;
}

EMSCRIPTEN_KEEPALIVE int pose_init(const char* bytes, std::size_t length) {
  if (!bytes || length == 0 || length > 64 * 1024 * 1024) return -1;
  model.assign(bytes, length);
  return pose_reset();
}

EMSCRIPTEN_KEEPALIVE const float* pose_output() { return output.data(); }

EMSCRIPTEN_KEEPALIVE int pose_process(
    const char* pixels, std::size_t length, int width, int height, double timestamp) {
  if (!detector || !pixels || width < 1 || height < 1 || width > 4096 || height > 4096 ||
      length != static_cast<std::size_t>(width) * height * 3 ||
      !std::isfinite(timestamp) || timestamp < 0 || timestamp > 9e12) return -1;
  const std::size_t stride = static_cast<std::size_t>(width) * 3;
  auto frame = std::make_shared<mediapipe::ImageFrame>(
      mediapipe::ImageFormat::SRGB, width, height,
      mediapipe::ImageFrame::kDefaultAlignmentBoundary);
  for (int row = 0; row < height; ++row) {
    std::memcpy(frame->MutablePixelData() + row * frame->WidthStep(), pixels + row * stride, stride);
  }
  const auto result = detector->DetectForVideo(mediapipe::Image(std::move(frame)), static_cast<int64_t>(timestamp));
  if (!result.ok()) return -1;
  if (result->pose_landmarks.empty() && result->pose_world_landmarks.empty()) return 1;
  if (result->pose_landmarks.size() != 1 || result->pose_world_landmarks.size() != 1) return -1;
  const auto& points = result->pose_landmarks.front().landmarks;
  const auto& world = result->pose_world_landmarks.front().landmarks;
  if (points.size() != kLandmarks || world.size() != kLandmarks) return -1;
  for (int i = 0; i < kLandmarks; ++i) {
    const auto& p = points[i];
    const auto& w = world[i];
    const std::array values{p.x, p.y, p.z, w.x, -w.y, w.z, p.visibility.value_or(0)};
    std::copy(values.begin(), values.end(), output.begin() + i * values.size());
  }
  return 0;
}

EMSCRIPTEN_KEEPALIVE int pose_dispose() {
  const bool closed = CloseDetector();
  std::string().swap(model);
  return closed ? 0 : -1;
}
}
