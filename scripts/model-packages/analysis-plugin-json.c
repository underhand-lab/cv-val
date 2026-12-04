#include "analysis-plugin.h"

void json_space(JsonReader *reader) {
    while (reader->at < reader->end && (*reader->at == ' ' || *reader->at == '\n' ||
           *reader->at == '\r' || *reader->at == '\t')) reader->at++;
}

int json_object_start(JsonReader *reader) {
    json_space(reader);
    if (reader->at == reader->end || *reader->at++ != '{') return reader->failed = 1, 0;
    return 1;
}

int json_array_start(JsonReader *reader) {
    json_space(reader);
    if (reader->at == reader->end || *reader->at++ != '[') return reader->failed = 1, 0;
    return 1;
}

int json_string(JsonReader *reader, char *value, size_t capacity) {
    json_space(reader);
    if (reader->at == reader->end || *reader->at++ != '"') return reader->failed = 1, 0;
    size_t length = 0;
    while (reader->at < reader->end && *reader->at != '"') {
        char byte = *reader->at++;
        if (byte == '\\') {
            if (reader->at == reader->end) return reader->failed = 1, 0;
            byte = *reader->at++;
            if (byte == 'u') {
                if (reader->end - reader->at < 4) return reader->failed = 1, 0;
                reader->at += 4;
                byte = '?';
            } else if (byte == 'n') byte = '\n';
            else if (byte == 'r') byte = '\r';
            else if (byte == 't') byte = '\t';
        }
        if (length + 1 < capacity) value[length++] = byte;
    }
    if (reader->at == reader->end) return reader->failed = 1, 0;
    reader->at++;
    if (!capacity || length >= capacity) return reader->failed = 1, 0;
    value[length] = 0;
    return 1;
}

int json_object_next(JsonReader *reader, int *first, char *key, size_t capacity) {
    json_space(reader);
    if (*first) *first = 0;
    else if (reader->at < reader->end && *reader->at == ',') reader->at++;
    else if (reader->at < reader->end && *reader->at == '}') { reader->at++; return 0; }
    else return reader->failed = 1, -1;
    json_space(reader);
    if (reader->at < reader->end && *reader->at == '}') { reader->at++; return 0; }
    if (!json_string(reader, key, capacity)) return -1;
    json_space(reader);
    if (reader->at == reader->end || *reader->at++ != ':') return reader->failed = 1, -1;
    return 1;
}

int json_array_next(JsonReader *reader, int *first) {
    json_space(reader);
    if (*first) *first = 0;
    else if (reader->at < reader->end && *reader->at == ',') reader->at++;
    else if (reader->at < reader->end && *reader->at == ']') { reader->at++; return 0; }
    else return reader->failed = 1, -1;
    json_space(reader);
    if (reader->at < reader->end && *reader->at == ']') { reader->at++; return 0; }
    return 1;
}

int json_equal(const char *left, const char *right) {
    while (*left && *left == *right) { left++; right++; }
    return !*left && !*right;
}

int json_number(JsonReader *reader, double *value) {
    json_space(reader);
    const char *at = reader->at;
    int negative = 0;
    if (at < reader->end && *at == '-') { negative = 1; at++; }
    double number = 0;
    int digits = 0;
    while (at < reader->end && *at >= '0' && *at <= '9') { number = number * 10 + (*at++ - '0'); digits++; }
    if (at < reader->end && *at == '.') {
        at++;
        double factor = 0.1;
        while (at < reader->end && *at >= '0' && *at <= '9') { number += (*at++ - '0') * factor; factor *= 0.1; digits++; }
    }
    if (!digits) return reader->failed = 1, 0;
    int exponent = 0, exp_sign = 1;
    if (at < reader->end && (*at == 'e' || *at == 'E')) {
        at++;
        if (at < reader->end && (*at == '-' || *at == '+')) { if (*at++ == '-') exp_sign = -1; }
        while (at < reader->end && *at >= '0' && *at <= '9') { exponent = exponent * 10 + (*at++ - '0'); if (exponent > 308) break; }
    }
    if (exponent) {
        double scale = 1;
        for (int i = 0; i < exponent && i < 308; i++) scale *= 10;
        number = exp_sign < 0 ? number / scale : number * scale;
    }
    reader->at = at;
    *value = negative ? -number : number;
    return 1;
}

int json_u64(JsonReader *reader, uint64_t *value) {
    json_space(reader);
    if (reader->at == reader->end || *reader->at < '0' || *reader->at > '9') return reader->failed = 1, 0;
    uint64_t number = 0;
    while (reader->at < reader->end && *reader->at >= '0' && *reader->at <= '9') {
        number = number * 10 + (uint64_t)(*reader->at++ - '0');
    }
    *value = number;
    return 1;
}

int json_skip(JsonReader *reader) {
    json_space(reader);
    if (reader->at == reader->end) return reader->failed = 1, 0;
    if (*reader->at == '"') { char ignored[2]; return json_string(reader, ignored, sizeof ignored); }
    if (*reader->at == '{') {
        if (!json_object_start(reader)) return 0;
        int first = 1; char key[128]; int next;
        while ((next = json_object_next(reader, &first, key, sizeof key)) > 0) if (!json_skip(reader)) return 0;
        return next == 0;
    }
    if (*reader->at == '[') {
        if (!json_array_start(reader)) return 0;
        int first = 1, next;
        while ((next = json_array_next(reader, &first)) > 0) if (!json_skip(reader)) return 0;
        return next == 0;
    }
    while (reader->at < reader->end && *reader->at != ',' && *reader->at != ']' && *reader->at != '}' &&
           *reader->at != ' ' && *reader->at != '\n') reader->at++;
    return 1;
}
