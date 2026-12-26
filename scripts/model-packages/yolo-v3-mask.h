/* yolo-v3-mapper.c의 배트 빌드에 포함되어 후보 마스크의 가장 큰 외곽선을 출력합니다. */
#define GRID 160
#define COEFFICIENTS 32
#define COEFFICIENT_CHANNEL 84
#define OUTLINE_POINTS 256
#define OUTSIDE -1e9f

static float prototypes[GRID][GRID][COEFFICIENTS];
static float mask[GRID + 2][GRID + 2];
static unsigned char visited[GRID + 2][GRID + 2];

typedef struct { int x, y, side; } Crack;
typedef struct { float x, y; } Point;
/* 오른쪽, 아래, 왼쪽, 위 */
static const int DX[4] = { 1, 0, -1, 0 }, DY[4] = { 0, 1, 0, -1 };

static int clamp_cell(float value) { return (int)min(max(value, 0), GRID - 1); }

static void build_mask(int index, float scale_x, float scale_y, float pad_x, float pad_y, Box box) {
    for (int y = 0; y < GRID + 2; y++) {
        for (int x = 0; x < GRID + 2; x++) { mask[y][x] = OUTSIDE; visited[y][x] = 0; }
    }
    int left = clamp_cell((box.x + pad_x) / scale_x - 1), right = clamp_cell((box.x + box.width + pad_x) / scale_x + 1);
    int top = clamp_cell((box.y + pad_y) / scale_y - 1), bottom = clamp_cell((box.y + box.height + pad_y) / scale_y + 1);
    for (int y = top; y <= bottom; y++) {
        for (int x = left; x <= right; x++) {
            float value = 0;
            for (int c = 0; c < COEFFICIENTS; c++) value += detections[COEFFICIENT_CHANNEL + c][index] * prototypes[y][x][c];
            mask[y + 1][x + 1] = value;
        }
    }
}

/* 마스크 안쪽 칸과 바깥쪽 칸 사이에서 값이 0이 되는 지점 */
static Point crossing(Crack at) {
    float inside = mask[at.y][at.x], outside = mask[at.y + DY[at.side]][at.x + DX[at.side]];
    float t = inside / (inside - outside);
    if (!(t >= 0 && t <= 1)) t = 0;
    return (Point){ at.x - 0.5f + t * DX[at.side], at.y - 0.5f + t * DY[at.side] };
}

static Crack advance(Crack at) {
    int turn = (at.side + 1) % 4;
    int x = at.x + DX[turn], y = at.y + DY[turn];
    if (!(mask[y][x] > 0)) return (Crack){ at.x, at.y, turn };
    if (!(mask[y + DY[at.side]][x + DX[at.side]] > 0)) return (Crack){ x, y, at.side };
    return (Crack){ x + DX[at.side], y + DY[at.side], (at.side + 3) % 4 };
}

/* 외곽선은 시계 방향이라 면적이 양수이고 구멍은 음수입니다. */
static float trace(Crack start, int *count) {
    float area = 0;
    Point previous = crossing(start);
    Crack at = start;
    *count = 0;
    do {
        if (at.side == 3) visited[at.y][at.x] = 1;
        at = advance(at);
        Point point = crossing(at);
        area += previous.x * point.y - point.x * previous.y;
        previous = point;
        ++*count;
    } while (at.x != start.x || at.y != start.y || at.side != start.side);
    return area;
}

static void outline(int index, Box box) {
    float scale_x = transform[4] / GRID, scale_y = transform[5] / GRID;
    float pad_x = (transform[4] - transform[0]) / 2, pad_y = (transform[5] - transform[1]) / 2;
    build_mask(index, scale_x, scale_y, pad_x, pad_y, box);
    Crack best = { 0, 0, 3 };
    float best_area = 0;
    int length_of_best = 0;
    for (int y = 1; y <= GRID; y++) {
        for (int x = 1; x <= GRID; x++) {
            if (!(mask[y][x] > 0) || mask[y - 1][x] > 0 || visited[y][x]) continue;
            Crack start = { x, y, 3 };
            int count;
            float area = trace(start, &count);
            if (area > best_area) { best = start; best_area = area; length_of_best = count; }
        }
    }
    int step = (length_of_best + OUTLINE_POINTS - 1) / OUTLINE_POINTS;
    for (int i = 0; i < length_of_best; i++, best = advance(best)) {
        if (i % step) continue;
        Point point = crossing(best);
        if (i) text(",");
        text("["); number(min(max(point.x * scale_x - pad_x, box.x), box.x + box.width), 1);
        text(","); number(min(max(point.y * scale_y - pad_y, box.y), box.y + box.height), 1);
        text("]");
    }
}
