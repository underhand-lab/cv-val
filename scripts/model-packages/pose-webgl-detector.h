#pragma once

#include <vector>
#include "pose-webgl-geometry.h"

namespace cvval::pose_webgl {
constexpr int detector_side = 224;
constexpr int detector_anchors = 2254;

inline bool alignment_to_roi(Point center, Point scale, Roi& roi) {
    constexpr double pi = 3.14159265358979323846;
    const double dx = scale.x - center.x;
    const double dy = scale.y - center.y;
    const double size = std::hypot(dx, dy) * 2.5;
    if (!(size > 0) || !std::isfinite(size)) return false;
    const double angle = pi / 2 + std::atan2(dy, dx);
    const double rotation = angle - 2 * pi * std::floor((angle + pi) / (2 * pi));
    roi = {center.x, center.y, size, rotation};
    return true;
}

struct Detection {
    double probability;
    double left, top, right, bottom;
    Point center, scale;
    int anchor;

    double area() const { return (right - left) * (bottom - top); }
};

inline double overlap(const Detection& a, const Detection& b) {
    const double width = std::max(0.0, std::min(a.right, b.right) - std::max(a.left, b.left));
    const double height = std::max(0.0, std::min(a.bottom, b.bottom) - std::max(a.top, b.top));
    const double intersection = width * height;
    return intersection ? intersection / (a.area() + b.area() - intersection) : 0;
}

inline bool detect_roi(const float* boxes, const float* logits, Roi frame, Roi& roi) {
    std::vector<Detection> detections;
    int index = 0;
    for (auto [side, copies] : {std::pair{28, 2}, std::pair{14, 2}, std::pair{7, 6}}) {
        for (int y = 0; y < side; ++y) {
            for (int x = 0; x < side; ++x) {
                const double anchor_x = (x + 0.5) / side;
                const double anchor_y = (y + 0.5) / side;
                for (int copy = 0; copy < copies; ++copy, ++index) {
                    const double probability = sigmoid(std::clamp(double(logits[index]), -100., 100.));
                    if (!(probability >= 0.3)) continue;
                    const float* box = boxes + index * 12;
                    const double width = box[2] / double(detector_side);
                    const double height = box[3] / double(detector_side);
                    if (!(width >= 0 && height >= 0)) continue;
                    const auto point = [&](int offset) {
                        return Point{anchor_x + box[offset] / double(detector_side),
                                     anchor_y + box[offset + 1] / double(detector_side)};
                    };
                    const auto [cx, cy] = point(0);
                    detections.push_back({probability, cx - width / 2, cy - height / 2,
                        cx + width / 2, cy + height / 2, point(4), point(6), index});
                }
            }
        }
    }
    if (detections.empty()) return false;
    std::sort(detections.begin(), detections.end(), [](const Detection& a, const Detection& b) {
        return a.probability == b.probability ? a.anchor < b.anchor : a.probability > b.probability;
    });
    const auto& first = detections.front();
    Point center{}, scale{};
    double weight = 0;
    for (const auto& detection : detections) {
        if (&detection != &first && overlap(first, detection) <= 0.5) continue;
        const double p = detection.probability;
        center.x += detection.center.x * p;
        center.y += detection.center.y * p;
        scale.x += detection.scale.x * p;
        scale.y += detection.scale.y * p;
        weight += p;
    }
    const Projection project(frame);
    return alignment_to_roi(project(center.x / weight, center.y / weight),
                            project(scale.x / weight, scale.y / weight), roi);
}
}  // namespace cvval::pose_webgl
