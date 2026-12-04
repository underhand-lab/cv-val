#pragma once

#define GL_SILENCE_DEPRECATION
#include <OpenGL/OpenGL.h>
#include <OpenGL/gl3.h>
#include <algorithm>
#include <string>
#include <unordered_map>

class NativeCglHost {
    struct Texture { GLuint name; int width, height; };
    CGLContextObj context = nullptr;
    GLuint framebuffer = 0, vao = 0, vertex = 0;
    int next = 1;
    size_t bytes = 0;
    std::unordered_map<int, Texture> textures;

    static GLuint compile(GLenum type, const char* source) {
        const GLuint shader = glCreateShader(type);
        glShaderSource(shader, 1, &source, nullptr);
        glCompileShader(shader);
        GLint success = 0;
        glGetShaderiv(shader, GL_COMPILE_STATUS, &success);
        if (success) return shader;
        glDeleteShader(shader);
        return 0;
    }

    bool activate() const { return context && CGLSetCurrentContext(context) == kCGLNoError; }

    bool attach(const Texture& texture) {
        glBindFramebuffer(GL_FRAMEBUFFER, framebuffer);
        glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, texture.name, 0);
        return glCheckFramebufferStatus(GL_FRAMEBUFFER) == GL_FRAMEBUFFER_COMPLETE;
    }

public:
    NativeCglHost() = default;
    NativeCglHost(const NativeCglHost&) = delete;
    NativeCglHost& operator=(const NativeCglHost&) = delete;

    ~NativeCglHost() { close(); }

    void close() {
        if (!context) return;
        if (CGLGetCurrentContext() == context) CGLSetCurrentContext(nullptr);
        CGLDestroyContext(context);
        context = nullptr;
        textures.clear();
    }

    bool open() {
        const CGLPixelFormatAttribute attributes[] = {
            kCGLPFAOpenGLProfile, static_cast<CGLPixelFormatAttribute>(kCGLOGLPVersion_3_2_Core),
            kCGLPFAAccelerated, static_cast<CGLPixelFormatAttribute>(0),
        };
        CGLPixelFormatObj format = nullptr;
        GLint count = 0;
        if (CGLChoosePixelFormat(attributes, &format, &count) || !format) return false;
        const auto status = CGLCreateContext(format, nullptr, &context);
        CGLDestroyPixelFormat(format);
        if (status || !activate()) return false;
        glGenFramebuffers(1, &framebuffer);
        glGenVertexArrays(1, &vao);
        vertex = compile(GL_VERTEX_SHADER, R"(#version 150
void main() {
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
})");
        glDisable(GL_DITHER);
        const int target = create(1, 1);
        if (!framebuffer || !vao || !vertex || target < 0) return false;
        const bool complete = attach(textures.at(target));
        release(target);
        return complete;
    }

    int create(int width, int height) {
        if (width < 1 || height < 1 || width > 1024 || height > 1024 ||
            textures.size() >= 256 || next == 0x7fffffff || !activate()) return -1;
        const size_t size = size_t(width) * height * 16;
        if (bytes + size > 128 * 1024 * 1024) return -1;
        GLuint name = 0;
        glGenTextures(1, &name);
        glBindTexture(GL_TEXTURE_2D, name);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
        glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA32F, width, height, 0, GL_RGBA, GL_FLOAT, nullptr);
        if (!name || glGetError() != GL_NO_ERROR) {
            glDeleteTextures(1, &name);
            return -1;
        }
        const int id = next++;
        textures.emplace(id, Texture{name, width, height});
        bytes += size;
        return id;
    }

    int release(int id) {
        const auto it = textures.find(id);
        if (it == textures.end() || !activate()) return -1;
        const auto t = it->second;
        glDeleteTextures(1, &t.name);
        bytes -= size_t(t.width) * t.height * 16;
        textures.erase(it);
        return 0;
    }

    int transfer(int id, float* pixels, size_t count, bool upload) {
        const auto it = textures.find(id);
        if (it == textures.end() || !activate()) return -1;
        const auto t = it->second;
        if (count < size_t(t.width) * t.height * 4) return -1;
        if (upload) {
            glBindTexture(GL_TEXTURE_2D, t.name);
            glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, t.width, t.height, GL_RGBA, GL_FLOAT, pixels);
        } else {
            if (!attach(t)) return -1;
            glReadPixels(0, 0, t.width, t.height, GL_RGBA, GL_FLOAT, pixels);
        }
        return glGetError() == GL_NO_ERROR ? 0 : -1;
    }

    int run(std::string source, const int* inputs, size_t count, int destination) {
        if (!count || count > 8 || source.size() > 16384 || !activate()) return -1;
        const auto output = textures.find(destination);
        if (output == textures.end()) return -1;
        for (size_t i = 0; i < count; ++i) {
            if (inputs[i] == destination || !textures.count(inputs[i])) return -1;
        }
        constexpr char header[] = "#version 300 es\n";
        if (source.compare(0, sizeof header - 1, header) != 0) return -1;
        source.replace(0, sizeof header - 1, "#version 150\n");
        for (const std::string token : {"precision highp float;", "precision highp int;", "highp "}) {
            for (size_t at = source.find(token); at != std::string::npos; at = source.find(token, at)) {
                source.erase(at, token.size());
            }
        }
        const GLuint fragment = compile(GL_FRAGMENT_SHADER, source.c_str());
        if (!fragment) return -1;
        const GLuint program = glCreateProgram();
        glAttachShader(program, vertex);
        glAttachShader(program, fragment);
        glLinkProgram(program);
        glDeleteShader(fragment);
        GLint linked = 0;
        glGetProgramiv(program, GL_LINK_STATUS, &linked);
        int status = -1;
        if (linked && attach(output->second)) {
            glUseProgram(program);
            for (size_t i = 0; i < count; ++i) {
                const auto uniform = "cvval_input" + std::to_string(i);
                glActiveTexture(GL_TEXTURE0 + i);
                glBindTexture(GL_TEXTURE_2D, textures.at(inputs[i]).name);
                GLint location = glGetUniformLocation(program, uniform.c_str());
                if (i == 0 && location < 0) location = glGetUniformLocation(program, "cvval_input");
                glUniform1i(location, i);
            }
            glBindVertexArray(vao);
            glViewport(0, 0, output->second.width, output->second.height);
            glDrawArrays(GL_TRIANGLES, 0, 3);
            status = glGetError() == GL_NO_ERROR ? 0 : -1;
        }
        glUseProgram(0);
        glActiveTexture(GL_TEXTURE0);
        glDeleteProgram(program);
        return status;
    }
};
