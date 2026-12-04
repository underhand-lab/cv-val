#ifndef CVVAL_ANALYSIS_PLUGIN_H
#define CVVAL_ANALYSIS_PLUGIN_H

#include <stdint.h>
#include <stddef.h>

typedef struct { const char *at, *end; int failed; } JsonReader;
typedef struct { double x, y, z, wx, wy, wz, score; int valid; } Joint;
typedef struct { Joint joints[33]; int detected; } PoseSample;
typedef struct { double x, y, width, height, confidence; int valid; } Box;
typedef struct { uint64_t index, time_us; uint16_t valid; float values[16]; } AnalysisFrame;

enum { PLUGIN_ANGLE, PLUGIN_VELOCITY, PLUGIN_ANGLE_VELOCITY, PLUGIN_HEIGHT,
       PLUGIN_GRF, PLUGIN_BALL, PLUGIN_BAT, PLUGIN_INVALID };

void json_space(JsonReader *reader);
int json_object_start(JsonReader *reader);
int json_object_next(JsonReader *reader, int *first, char *key, size_t capacity);
int json_array_start(JsonReader *reader);
int json_array_next(JsonReader *reader, int *first);
int json_string(JsonReader *reader, char *value, size_t capacity);
int json_number(JsonReader *reader, double *value);
int json_u64(JsonReader *reader, uint64_t *value);
int json_skip(JsonReader *reader);
int json_equal(const char *left, const char *right);

int plugin_kind(const char *id);
int parse_plugin_input(const char *input, size_t length, int kind, AnalysisFrame *frames, size_t capacity, size_t *count);
void reset_plugin_metrics(int kind);
void process_pose_metrics(int kind, const PoseSample *pose, AnalysisFrame *frame);
void process_ball_metrics(const Box *box, AnalysisFrame *frame);
void process_bat_metrics(const Box *box, AnalysisFrame *frame);
int write_plugin_output(int kind, const AnalysisFrame *frames, size_t count, char *output, size_t capacity);
void write_text(const char *value);
void write_number(double value);
void write_u64(uint64_t value);
void write_null(void);
int output_size(void);
char *output_buffer(void);

#endif
