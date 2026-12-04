#include <stdint.h>

#define IMPORT(module, name) __attribute__((import_module(module), import_name(name)))
#define EXPORT(name) __attribute__((export_name(name)))

IMPORT("cvval", "asset_size") int asset_size(const char*, int);
IMPORT("cvval", "asset_read") int asset_read(const char*, int, int, void*, int);
IMPORT("cvval", "engine_write") int engine_write(const void*, int, int);
IMPORT("cvval", "engine_read") int engine_read(int, void*, int);
#ifdef CVVAL_POSE_DUAL_ENGINE
IMPORT("cvval", "engine_is_gpu") int engine_is_gpu(void);
static const char gpu_model_path[] = "assets/pose-webgl-atlas.bin";
#endif
IMPORT("cvval_engine", "pose_alloc") int pose_alloc(int);
IMPORT("cvval_engine", "pose_free") void pose_free(int);
IMPORT("cvval_engine", "pose_init") int pose_init(int, int);
IMPORT("cvval_engine", "pose_reset") int pose_reset(void);
IMPORT("cvval_engine", "pose_process") int pose_process(int, int, int, int, double);
IMPORT("cvval_engine", "pose_output") int pose_output(void);
IMPORT("cvval_engine", "pose_dispose") int pose_dispose(void);

extern unsigned char __heap_base;
static char output[16 * 1024];
static char* cursor;
static int json_valid;
static const char error[] = "{\"code\":\"POSE_ENGINE_FAILED\",\"message\":\"Pose engine operation failed\"}";
static const char empty[] = "{\"status\":\"not_detected\",\"items\":[]}";
static const char* result;
static int result_size;
static float points[33][7];
static const char model_path[] = "assets/pose_landmarker.task";
static const char* const names[] = {
  "NOSE", "L_EYE_INNER", "L_EYE", "L_EYE_OUTER", "R_EYE_INNER", "R_EYE", "R_EYE_OUTER",
  "L_EAR", "R_EAR", "L_MOUTH", "R_MOUTH", "L_SHOULDER", "R_SHOULDER", "L_ELBOW", "R_ELBOW",
  "L_WRIST", "R_WRIST", "L_PINKY", "R_PINKY", "L_INDEX", "R_INDEX", "L_THUMB", "R_THUMB",
  "L_HIP", "R_HIP", "L_KNEE", "R_KNEE", "L_ANKLE", "R_ANKLE", "L_HEEL", "R_HEEL",
  "L_FOOT_INDEX", "R_FOOT_INDEX",
};

static int fail(void) {
  result = error;
  result_size = sizeof(error) - 1;
  return 1;
}

static void character(char byte) {
  if (cursor != output + sizeof(output)) *cursor++ = byte;
  else json_valid = 0;
}

static void text(const char* value) {
  for (; *value; ++value) character(*value);
}

static void number(float value) {
  if (!(value >= -1e9f && value <= 1e9f)) {
    json_valid = 0;
    return;
  }
  if (value < 0) {
    character('-');
    value = -value;
  }
  uint64_t units = (uint64_t)((double)value * 10000000.0 + 0.5);
  uint32_t whole = units / 10000000;
  char digits[10];
  int count = 0;
  do {
    digits[count++] = '0' + whole % 10;
    whole /= 10;
  } while (whole);
  while (count) character(digits[--count]);
  character('.');
  for (uint32_t scale = 1000000; scale; scale /= 10) character('0' + (units / scale) % 10);
}

static void joints(int offset, int count) {
  character('{');
  for (int i = 0; i < 33; ++i) {
    if (i) character(',');
    character('"');
    text(names[i]);
    text("\":");
    if (count > 1) character('[');
    for (int j = 0; j < count; ++j) {
      if (j) character(',');
      number(points[i][offset + j]);
    }
    if (count > 1) character(']');
  }
  character('}');
}

static void observations(int width, int height) {
  text("{\"status\":\"detected\",\"items\":[{\"joints\":{");
  for (int i = 0; i < 33; ++i) {
    if (i) character(',');
    character('"'); text(names[i]); text("\":{\"x\":");
    number(points[i][0] * width);
    text(",\"y\":"); number(points[i][1] * height);
    text(",\"z\":"); number(points[i][2] * width);
    text(",\"world\":{\"x\":"); number(points[i][3]);
    text(",\"y\":"); number(points[i][4]);
    text(",\"z\":"); number(points[i][5]);
    text("},\"visibility\":"); number(points[i][6]);
    character('}');
  }
  text("}}]}");
}

EXPORT("cv_alloc") void* cv_alloc(int size) {
  if (size <= 0 || size > 64 * 1024 * 1024) return 0;
  uintptr_t pointer = (uintptr_t)&__heap_base;
  unsigned needed = (pointer + size + 65535u) / 65536u;
  unsigned current = __builtin_wasm_memory_size(0);
  if (needed > current && __builtin_wasm_memory_grow(0, needed - current) == (unsigned)-1) return 0;
  return &__heap_base;
}

EXPORT("cv_free") void cv_free(void* pointer, int size) {
  (void)pointer;
  (void)size;
}

EXPORT("cv_init") int cv_init(const void* options, int options_size) {
  (void)options;
  (void)options_size;
  const char* path = model_path;
  int path_size = sizeof(model_path) - 1;
#ifdef CVVAL_POSE_DUAL_ENGINE
  if (engine_is_gpu()) {
    path = gpu_model_path;
    path_size = sizeof(gpu_model_path) - 1;
  }
#endif
  int size = asset_size(path, path_size);
  if (size <= 0) return fail();
  void* data = cv_alloc(size);
  int target = pose_alloc(size);
  if (!data || !target ||
      asset_read(path, path_size, 0, data, size) != size ||
      engine_write(data, target, size) != size) {
    pose_free(target);
    return fail();
  }
  int status = pose_init(target, size);
  pose_free(target);
  result_size = 0;
  return status == 0 ? 0 : fail();
}

EXPORT("cv_reset") int cv_reset(void) {
  result_size = 0;
  return pose_reset() == 0 ? 0 : fail();
}

EXPORT("cv_process") int cv_process(const void* input, int size, int width, int height, double time) {
  int target = pose_alloc(size);
  if (!target) return fail();
  int copied = engine_write(input, target, size);
  int status = copied == size ? pose_process(target, size, width, height, time) : -1;
  pose_free(target);
  if (status == 1) {
    result = empty;
    result_size = sizeof(empty) - 1;
    return 0;
  }
  if (status != 0 || engine_read(pose_output(), points, sizeof(points)) != sizeof(points)) return fail();
  cursor = output;
  json_valid = 1;
  observations(width, height);
  if (!json_valid) return fail();
  result = output;
  result_size = cursor - output;
  return 0;
}

EXPORT("cv_output_ptr") const char* cv_output_ptr(void) { return result; }
EXPORT("cv_output_len") int cv_output_len(void) { return result_size; }
EXPORT("cv_dispose") void cv_dispose(void) { (void)pose_dispose(); }
