#include <node_api.h>
#include <memory>
#include "native-cgl-host.h"

namespace {
napi_value integer(napi_env env, int value) {
    napi_value result;
    napi_create_int32(env, value, &result);
    return result;
}

napi_value open(napi_env env, napi_callback_info) {
    auto host = std::make_unique<NativeCglHost>();
    napi_value result;
    if (!host->open()) {
        napi_get_null(env, &result);
        return result;
    }
    napi_create_external(env, host.get(), [](napi_env, void* data, void*) {
        delete static_cast<NativeCglHost*>(data);
    }, nullptr, &result);
    host.release();
    return result;
}

bool typed(napi_env env, napi_value value, napi_typedarray_type expected, size_t& count, void*& data) {
    napi_typedarray_type type;
    return napi_get_typedarray_info(env, value, &type, &count, &data, nullptr, nullptr) == napi_ok &&
        type == expected && data;
}

enum Operation { CREATE, RELEASE, UPLOAD, DOWNLOAD, RUN, CLOSE };

template <Operation op>
napi_value call(napi_env env, napi_callback_info info) {
    size_t size = 4;
    napi_value args[4];
    napi_get_cb_info(env, info, &size, args, nullptr, nullptr);
    void* raw = nullptr;
    constexpr size_t required = op == CLOSE ? 1 : op == RELEASE ? 2 : op == RUN ? 4 : 3;
    if (size != required || napi_get_value_external(env, args[0], &raw) != napi_ok || !raw) return integer(env, -1);
    auto& host = *static_cast<NativeCglHost*>(raw);
    if constexpr (op == CLOSE) {
        host.close();
        return integer(env, 0);
    }
    int32_t id;
    if (napi_get_value_int32(env, args[1], &id) != napi_ok) return integer(env, -1);
    if constexpr (op == CREATE) {
        int32_t height;
        if (napi_get_value_int32(env, args[2], &height) != napi_ok) return integer(env, -1);
        return integer(env, host.create(id, height));
    }
    if constexpr (op == RELEASE) return integer(env, host.release(id));
    size_t count;
    void* data;
    if constexpr (op == UPLOAD || op == DOWNLOAD) {
        if (!typed(env, args[2], napi_float32_array, count, data)) return integer(env, -1);
        return integer(env, host.transfer(id, static_cast<float*>(data), count, op == UPLOAD));
    }
    if constexpr (op == RUN) {
        size_t length;
        if (!typed(env, args[2], napi_int32_array, count, data) ||
            napi_get_value_string_utf8(env, args[3], nullptr, 0, &length) != napi_ok ||
            !length || length > 16384) return integer(env, -1);
        std::string shader(length + 1, '\0');
        napi_get_value_string_utf8(env, args[3], shader.data(), shader.size(), &length);
        shader.resize(length);
        return integer(env, host.run(std::move(shader), static_cast<int*>(data), count, id));
    }
    return integer(env, -1);
}
}

NAPI_MODULE_INIT() {
    const napi_property_descriptor properties[] = {
        {"open", nullptr, open, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"close", nullptr, call<CLOSE>, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"create", nullptr, call<CREATE>, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"release", nullptr, call<RELEASE>, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"upload", nullptr, call<UPLOAD>, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"download", nullptr, call<DOWNLOAD>, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"run", nullptr, call<RUN>, nullptr, nullptr, nullptr, napi_default, nullptr},
    };
    napi_define_properties(env, exports, sizeof properties / sizeof *properties, properties);
    return exports;
}
