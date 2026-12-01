#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>

namespace cvval::pose_webgl {

struct Point { double x, y; };
struct Roi { double x, y, size, rotation; };

struct Projection {
    Roi roi;
    double cosine;
    double sine;

    explicit Projection(Roi value)
        : roi(value), cosine(std::cos(value.rotation)), sine(std::sin(value.rotation)) {}

    Point operator()(double u, double v) const {
        const double x = (u - 0.5) * roi.size;
        const double y = (v - 0.5) * roi.size;
        return {roi.x + cosine * x - sine * y, roi.y + sine * x + cosine * y};
    }
};

inline void crop_rgb(const uint8_t* rgb, int width, int height, Roi roi,
                     int side, bool detector, float* output) {
    const Projection project(roi);
    const auto pixel = [&](int x, int y, int channel) {
        if (detector && (x < 0 || x >= width || y < 0 || y >= height)) return 0;
        const int row = std::clamp(y, 0, height - 1);
        const int column = std::clamp(x, 0, width - 1);
        return int(rgb[(row * width + column) * 3 + channel]);
    };
    for (int y = 0; y < side; ++y) {
        for (int x = 0; x < side; ++x) {
            const Point source = project(double(x) / side, double(y) / side);
            const double sx = std::floor(source.x * 32 + 0.5) / 32;
            const double sy = std::floor(source.y * 32 + 0.5) / 32;
            const int left = int(std::floor(sx));
            const int top = int(std::floor(sy));
            const double fx = sx - left;
            const double fy = sy - top;
            for (int c = 0; c < 3; ++c) {
                const double a = pixel(left, top, c) * (1 - fx) + pixel(left + 1, top, c) * fx;
                const double b = pixel(left, top + 1, c) * (1 - fx) + pixel(left + 1, top + 1, c) * fx;
                const double value = std::floor(a * (1 - fy) + b * fy + 0.5) / 255;
                *output++ = float(detector ? value * 2 - 1 : value);
            }
        }
    }
}

inline double sigmoid(double value) { return 1 / (1 + std::exp(-value)); }

inline Point refine_landmark(const float* landmarks, const float* heatmap, int index) {
    const Point base{landmarks[index * 5] / 256.0, landmarks[index * 5 + 1] / 256.0};
    if (!(base.x >= 0 && base.x < 1 && base.y >= 0 && base.y < 1)) return base;
    const int column = int(base.x * 64);
    const int row = int(base.y * 64);
    double sum = 0, maximum = 0, weighted_x = 0, weighted_y = 0;
    for (int y = std::max(0, row - 3); y <= std::min(63, row + 3); ++y) {
        for (int x = std::max(0, column - 3); x <= std::min(63, column + 3); ++x) {
            const double weight = sigmoid(heatmap[(y * 64 + x) * 39 + index]);
            sum += weight;
            maximum = std::max(maximum, weight);
            weighted_x += x * weight;
            weighted_y += y * weight;
        }
    }
    return maximum >= 0.5 && sum ? Point{weighted_x / sum / 64, weighted_y / sum / 64} : base;
}

inline void project_pose(const float* landmarks, const float* heatmap, const float* world,
                         Roi roi, int width, int height, float (*poses)[7], Point (&alignment)[2]) {
    const Projection project(roi);
    for (int i = 0; i < 35; ++i) {
        const Point refined = refine_landmark(landmarks, heatmap, i);
        const Point p = project(refined.x, refined.y);
        if (i >= 33) {
            alignment[i - 33] = p;
            continue;
        }
        const float* w = world + i * 3;
        float* out = poses[i];
        out[0] = float(p.x / width);
        out[1] = float(p.y / height);
        out[2] = float(landmarks[i * 5 + 2] / 256.0 * roi.size / width);
        out[3] = float(project.cosine * w[0] - project.sine * w[1]);
        out[4] = float(-(project.sine * w[0] + project.cosine * w[1]));
        out[5] = w[2];
        out[6] = float(sigmoid(landmarks[i * 5 + 3]));
    }
}
}  // namespace cvval::pose_webgl
