#define IMPORT(name) __attribute__((import_module("cvval_stage"), import_name(name)))
#define EXPORT(name) __attribute__((export_name(name)))
IMPORT("input_read") int input_read(int, void *, int);

#ifdef BAT
#define CHANNELS 116
#define SCORE_CHANNEL 38
#else
#define CHANNELS 84
#define SCORE_CHANNEL 36
#endif

#define COUNT 8400
static float detections[CHANNELS][COUNT], transform[6];
#ifdef BAT
static char output[32768];
#else
static char output[1024];
#endif
static int length;

typedef struct { float x, y, width, height, confidence; } Box;

static float min(float a, float b) { return a < b ? a : b; }
static float max(float a, float b) { return a > b ? a : b; }

static void text(const char *value) {
    while (*value) output[length++] = *value++;
}

static void number(float value, int place) {
    int unit = place * 10;
    unsigned scaled = (unsigned)(value * unit + 0.5f);
    unsigned whole = scaled / unit;
    char digits[12];
    int count = 0;
    do { digits[count++] = '0' + whole % 10; whole /= 10; } while (whole);
    while (count) output[length++] = digits[--count];
    output[length++] = '.';
    for (; place; place /= 10) output[length++] = '0' + scaled / place % 10;
}

#ifdef BAT
#include "yolo-v3-mask.h"

static float overlap(Box a, Box b) {
    float width = min(a.x + a.width, b.x + b.width) - max(a.x, b.x);
    float height = min(a.y + a.height, b.y + b.height) - max(a.y, b.y);
    float intersection = max(0, width) * max(0, height);
    return intersection / (a.width * a.height + b.width * b.height - intersection);
}
#endif

static Box box_at(int index) {
    float sx = transform[4] / transform[2], sy = transform[5] / transform[3];
    float x = detections[0][index] * sx, y = detections[1][index] * sy;
    float score = detections[SCORE_CHANNEL][index];
#ifdef BAT
    x -= (transform[4] - transform[0]) / 2;
    y -= (transform[5] - transform[1]) / 2;
#endif
    float dx = detections[2][index] * sx / 2, dy = detections[3][index] * sy / 2;
    float left = max(x - dx, 0), top = max(y - dy, 0);
    return (Box){ left, top, min(x + dx, transform[0]) - left, min(y + dy, transform[1]) - top, score };
}

EXPORT("cv_stage_process") int process(void) {
    if (input_read(0, detections, sizeof detections) != sizeof detections ||
#ifdef BAT
        input_read(1, prototypes, sizeof prototypes) != sizeof prototypes ||
        input_read(2, transform, sizeof transform) != sizeof transform) return 1;
    int indices[5];
#else
        input_read(1, transform, sizeof transform) != sizeof transform) return 1;
#endif
    Box selected[5];
    int count = 0;
    for (; count < 5; count++) {
        int best = -1;
        float score = 0.25f;
        for (int i = 0; i < COUNT; i++) {
            float confidence = detections[SCORE_CHANNEL][i];
            if (!(confidence > score && confidence <= 1)) continue;
            Box candidate = box_at(i);
#ifdef BAT
            if (!(candidate.width >= 0.001f && candidate.height >= 0.001f)) continue;
            int suppressed = 0;
            for (int previous = 0; previous < count; previous++) {
                if (overlap(candidate, selected[previous]) > 0.45f) { suppressed = 1; break; }
            }
            if (suppressed) continue;
#else
            if (!(candidate.x >= 0 && candidate.x < transform[0] &&
                  candidate.y >= 0 && candidate.y < transform[1])) continue;
#endif
            best = i;
            score = confidence;
        }
        if (best < 0) break;
        selected[count] = box_at(best);
#ifdef BAT
        indices[count] = best;
#endif
        detections[SCORE_CHANNEL][best] = 0;
    }

    length = 0;
    if (!count) { text("{\"status\":\"not_detected\",\"items\":[]}"); return 0; }
    text("{\"status\":\"detected\",\"items\":[");
    for (int i = 0; i < count; i++) {
        Box box = selected[i];
        if (i) text(",");
        text("{\"x\":"); number(box.x, 100);
        text(",\"y\":"); number(box.y, 100);
        text(",\"width\":"); number(box.width, 100);
        text(",\"height\":"); number(box.height, 100);
        text(",\"confidence\":"); number(box.confidence, 100);
#ifdef BAT
        text(",\"outline\":["); outline(indices[i], box); text("]");
#endif
        text("}");
    }
    text("]}");
    return 0;
}

EXPORT("cv_stage_output_ptr") const char *ptr(void) { return output; }
EXPORT("cv_stage_output_len") int len(void) { return length; }
