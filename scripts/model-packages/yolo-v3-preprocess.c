#define IMPORT(name) __attribute__((import_module("cvval_stage"), import_name(name)))
#define EXPORT(name) __attribute__((export_name(name)))
IMPORT("input_size") int input_size(int);
IMPORT("input_read") int input_read(int, void *, int);

#define MAX_FRAME_BYTES (64 * 1024 * 1024)
#define SIZE 640
static unsigned char frame[MAX_FRAME_BYTES + 8];
static struct { unsigned rank; unsigned dims[4]; float pixels[SIZE * SIZE * 3]; } tensor = { 4, {1, SIZE, SIZE, 3}, {0} };
static float transform[6];
static unsigned width, height;

static unsigned word(int offset) {
    return (unsigned)frame[offset] | ((unsigned)frame[offset + 1] << 8) |
        ((unsigned)frame[offset + 2] << 16) | ((unsigned)frame[offset + 3] << 24);
}
static int floor_int(double value) {
    int n = (int)value;
    return value < n ? n - 1 : n;
}
static double pixel(int x, int y, int channel) {
    if (x < 0 || y < 0 || (unsigned)x >= width || (unsigned)y >= height) return 0;
    return frame[8 + ((unsigned)y * width + (unsigned)x) * 3 + channel];
}

EXPORT("cv_stage_process") int process(void) {
    int size = input_size(0);
    if (size < 11 || size > MAX_FRAME_BYTES + 8 || input_read(0, frame, size) != size) return 1;
    width = word(0); height = word(4);
    if (!width || !height || (unsigned long long)width * height * 3 != (unsigned)(size - 8)) return 1;
    unsigned side = width > height ? width : height;
#ifdef CENTERED
    double left_pad = (side - width) / 2.0, top_pad = (side - height) / 2.0;
#else
    double left_pad = 0, top_pad = 0;
#endif
    for (int y = 0; y < SIZE; y++) {
        double row = (double)y * side / SIZE - top_pad;
        int top = floor_int(row), bottom = top + 1 < (int)side ? top + 1 : (int)side - 1;
        double fy = row - top;
        for (int x = 0; x < SIZE; x++) {
            double column = (double)x * side / SIZE - left_pad;
            int left = floor_int(column), right = left + 1 < (int)side ? left + 1 : (int)side - 1;
            double fx = column - left;
            for (int channel = 0; channel < 3; channel++) {
                double a = pixel(left, top, channel) * (1 - fx) + pixel(right, top, channel) * fx;
                double b = pixel(left, bottom, channel) * (1 - fx) + pixel(right, bottom, channel) * fx;
                tensor.pixels[(y * SIZE + x) * 3 + channel] = (float)((a * (1 - fy) + b * fy) / 255);
            }
        }
    }
    transform[0] = width; transform[1] = height;
    transform[2] = SIZE; transform[3] = SIZE; transform[4] = side; transform[5] = side;
    return 0;
}
EXPORT("cv_stage_output_ptr") void *output_ptr(int index) { return index == 0 ? (void *)&tensor : (void *)transform; }
EXPORT("cv_stage_output_len") int output_len(int index) { return index == 0 ? sizeof(tensor) : sizeof(transform); }
