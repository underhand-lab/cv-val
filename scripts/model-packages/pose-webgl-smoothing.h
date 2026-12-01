#pragma once

#include <cmath>

namespace cvval::pose_webgl {

class PoseSmoothing {
    struct Axis {
        double raw, filtered, velocity;
    };
    Axis axes[33][6]{};
    float visibility[33]{};
    double previous_time = -1;

    static double alpha(double cutoff, double seconds) {
        constexpr double tau = 6.283185307179586;
        const double factor = tau * cutoff * seconds;
        return factor / (1 + factor);
    }

public:
    void reset() { previous_time = -1; }

    void apply(float (&points)[33][7], double time_ms, double roi_size, int width, int height) {
        const bool first = previous_time < 0;
        const double seconds = (time_ms - previous_time) / 1000;
        previous_time = time_ms;
        const double derivative_alpha = alpha(1, seconds);
        const double dimensions[] = {double(width), double(height), double(width), 1, 1, 1};
        for (int i = 0; i < 33; ++i) {
            for (int j = 0; j < 6; ++j) {
                auto& axis = axes[i][j];
                const double value = points[i][j] * dimensions[j];
                if (first || (j < 3 && !(roi_size > 1e-6))) {
                    axis = {value, value, 0};
                    continue;
                }
                const bool image = j < 3;
                const double scale = image ? 1 / roi_size : 1;
                const double rate = (value - axis.raw) * scale / seconds;
                axis.velocity += derivative_alpha * (rate - axis.velocity);
                const double cutoff = (image ? 0.05 : 0.1) + (image ? 80 : 40) * std::abs(axis.velocity);
                axis.filtered += alpha(cutoff, seconds) * (value - axis.filtered);
                axis.raw = value;
                points[i][j] = float(axis.filtered / dimensions[j]);
            }
            visibility[i] = first ? points[i][6] : 0.1f * points[i][6] + 0.9f * visibility[i];
            points[i][6] = visibility[i];
        }
    }
};
}  // namespace cvval::pose_webgl
