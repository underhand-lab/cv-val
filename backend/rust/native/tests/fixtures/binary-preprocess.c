#define IMPORT(name) __attribute__((import_module("cvval_stage"), import_name(name)))
#define EXPORT(name) __attribute__((export_name(name)))
IMPORT("input_size") int input_size(int);
IMPORT("input_read") int input_read(int, void *, int);
static unsigned char frame[1024];
static struct { unsigned rank; unsigned dims[4]; float pixels[640 * 640 * 3]; } tensor = { 4, {1, 640, 640, 3}, {0} };
static float transform[] = {4, 2, 640, 640, 4, 4};
EXPORT("cv_stage_process") int process(void) {
    int size = input_size(0);
    if (size < 9 || size > sizeof(frame) || input_read(0, frame, size) != size) return 1;
    tensor.pixels[0] = frame[8] / 255.0f;
    return 0;
}
EXPORT("cv_stage_output_ptr") void *output_ptr(int index) { return index == 0 ? (void *)&tensor : (void *)transform; }
EXPORT("cv_stage_output_len") int output_len(int index) { return index == 0 ? sizeof(tensor) : sizeof(transform); }
