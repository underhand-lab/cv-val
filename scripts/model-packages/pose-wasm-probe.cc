#include <array>
#include <cstring>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <limits>
#include <memory>
#include <string>
#include <utility>
#include <vector>

#include "mediapipe/framework/formats/image.h"
#include "mediapipe/framework/formats/image_frame.h"
#include "mediapipe/tasks/cc/vision/pose_landmarker/pose_landmarker.h"

namespace {
template <typename Joint>
void PrintCoordinates(const std::vector<Joint>& joints, bool invert_y) {
  std::cout << '[';
  const char* separator = "";
  for (const auto& joint : joints) {
    std::cout << separator << '[' << joint.x << ',' << (invert_y ? -joint.y : joint.y)
              << ',' << joint.z << ']';
    separator = ",";
  }
  std::cout << ']';
}
}  // namespace

int main(int argc, char** argv) {
  if (argc != 5) {
    std::cerr << "Usage: pose_probe <model.task> <rgb24> <width> <height>\n";
    return 2;
  }
  const int width = std::stoi(argv[3]);
  const int height = std::stoi(argv[4]);
  if (width < 1 || width > 4096 || height < 1 || height > 4096) return 2;
  const std::size_t stride = static_cast<std::size_t>(width) * 3;
  std::vector<char> pixels(stride * height);
  std::ifstream input(argv[2], std::ios::binary);
  if (!input.read(pixels.data(), pixels.size()) || input.peek() != std::char_traits<char>::eof()) {
    std::cerr << "RGB24 byte count does not match image size\n";
    return 2;
  }

  std::ifstream model_input(argv[1], std::ios::binary | std::ios::ate);
  const auto model_size = model_input.tellg();
  if (model_size <= 0 || model_size > 64 * 1024 * 1024) return 2;
  std::string model(static_cast<std::size_t>(model_size), '\0');
  model_input.seekg(0);
  if (!model_input.read(model.data(), model.size())) return 2;

  namespace pose = mediapipe::tasks::vision::pose_landmarker;
  std::cout << std::setprecision(std::numeric_limits<float>::max_digits10);
  const auto run = [&](const std::vector<char>& frame_pixels, bool expect_pose) -> bool {
    auto options = std::make_unique<pose::PoseLandmarkerOptions>();
    options->base_options.model_asset_buffer = std::make_unique<std::string>(model);
    options->running_mode = mediapipe::tasks::vision::core::RunningMode::VIDEO;
    options->min_pose_detection_confidence = 0.3f;
    options->min_tracking_confidence = 0.3f;
    auto detector = pose::PoseLandmarker::Create(std::move(options));
    if (!detector.ok()) {
      std::cerr << detector.status() << '\n';
      return false;
    }
    for (const int timestamp : std::array{0, 33}) {
      if (!expect_pose && timestamp != 0) break;
      auto frame = std::make_shared<mediapipe::ImageFrame>(
          mediapipe::ImageFormat::SRGB, width, height,
          mediapipe::ImageFrame::kDefaultAlignmentBoundary);
      for (int row = 0; row < height; ++row) {
        std::memcpy(frame->MutablePixelData() + row * frame->WidthStep(),
                    frame_pixels.data() + row * stride, stride);
      }
      auto result = (*detector)->DetectForVideo(mediapipe::Image(std::move(frame)), timestamp);
      if (!result.ok()) {
        std::cerr << result.status() << '\n';
        return false;
      }
      if (!expect_pose) {
        if (!result->pose_landmarks.empty() || !result->pose_world_landmarks.empty()) return false;
        std::cout << "null\n";
        continue;
      }
      if (result->pose_landmarks.size() != 1 || result->pose_world_landmarks.size() != 1) {
        std::cerr << "Expected one pose at " << timestamp << " ms\n";
        return false;
      }
      const auto& points = result->pose_landmarks.front().landmarks;
      const auto& world = result->pose_world_landmarks.front().landmarks;
      if (points.size() != 33 || world.size() != 33) return false;
      std::cout << "{\"points\":";
      PrintCoordinates(points, false);
      std::cout << ",\"world\":";
      PrintCoordinates(world, true);
      std::cout << ",\"scores\":[";
      const char* separator = "";
      for (const auto& point : points) {
        std::cout << separator << point.visibility.value_or(0);
        separator = ",";
      }
      std::cout << "]}\n";
    }
    const auto status = (*detector)->Close();
    if (!status.ok()) std::cerr << status << '\n';
    return status.ok();
  };
  const std::vector<char> blank(pixels.size(), 0);
  return run(pixels, true) && run(blank, false) && run(pixels, true) ? 0 : 1;
}
