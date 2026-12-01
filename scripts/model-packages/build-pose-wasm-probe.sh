#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
output="$root/out/pose-wasm-probe"
source=pose-wasm-probe.cc
mode=probe
case "${1:-}" in
  '') ;;
  --engine) source=pose-wasm-engine.cc; mode=engine ;;
  --gpu) source=pose-wasm-engine.cc; mode=gpu ;;
  *) echo "Usage: $0 [--engine|--gpu]" >&2; exit 1 ;;
esac
mkdir -p "$output"
docker run --rm -i --platform linux/amd64 \
  --mount type=volume,source=cvval-pose-032-bazel,target=/cache \
  --mount "type=bind,source=$output,target=/output" \
  --env "CVVAL_POSE_BUILD=$mode" \
  --mount "type=bind,source=$root/scripts/model-packages/$source,target=/pose_probe.cc,readonly" \
  --mount "type=bind,source=$root/scripts/model-packages/build-pose-opencv-wasm.sh,target=/build-opencv.sh,readonly" \
  --mount "type=bind,source=$root/scripts/model-packages/collect-pose-engine-notices.sh,target=/collect-notices.sh,readonly" \
  emscripten/emsdk:4.0.6 bash -s <<'CONTAINER'
set -euo pipefail
bash /build-opencv.sh
source_revision=8317ba78778738ba90a521e7e4580a2ba0129c81
git -c advice.detachedHead=false clone -q --depth 1 --branch v0.10.32 https://github.com/google-ai-edge/mediapipe.git /tmp/mediapipe
git -c advice.detachedHead=false clone -q --depth 1 --branch 4.0.6 https://github.com/emscripten-core/emsdk.git /tmp/emsdk-bazel
cd /tmp/mediapipe
test "$(git rev-parse HEAD)" = "$source_revision"

curl -fsSL --max-time 60 https://releases.bazel.build/7.4.1/release/bazel-7.4.1-linux-x86_64 -o /tmp/bazel
chmod +x /tmp/bazel
cat >> WORKSPACE <<'STAR'

local_repository(name = "emsdk", path = "/tmp/emsdk-bazel/bazel")
local_repository(name = "cvval_wasm_opencv", path = "/cache/opencv-3.4.11-emscripten-4.0.6-serial")
load("@emsdk//:deps.bzl", emsdk_deps = "deps")
emsdk_deps()
load("@emsdk//:emscripten_deps.bzl", emsdk_toolchain_deps = "emscripten_deps")
emsdk_toolchain_deps(emscripten_version = "4.0.6")
load("@emsdk//:toolchains.bzl", "register_emscripten_toolchains")
register_emscripten_toolchains()
STAR

mkdir cvval_pose_probe
cat > cvval_pose_probe/pthreadpool-wasm.patch <<'PATCH'
--- a/BUILD.bazel
+++ b/BUILD.bazel
@@ -405,8 +405,6 @@
 config_setting(
     name = "emscripten",
-    values = {
-        "crosstool_top": "//toolchain:emscripten",
-    },
+    constraint_values = ["@platforms//cpu:wasm32"],
 )

 config_setting(
PATCH
cat > cvval_pose_probe/glog-wasm.patch <<'PATCH'
--- a/src/glog/platform.h
+++ b/src/glog/platform.h
@@ -50,6 +50,8 @@
 #define GLOG_OS_NETBSD
 #elif defined(__OpenBSD__)
 #define GLOG_OS_OPENBSD
+#elif defined(__EMSCRIPTEN__)
+#define GLOG_OS_EMSCRIPTEN
 #else
 // TODO(hamaji): Add other platforms.
 #error Platform not supported by glog. Please consider to contribute platform information by submitting a pull request on Github.
PATCH
python3 - <<'PYTHON'
from pathlib import Path

wrapper = Path("/tmp/emsdk-bazel/bazel/emscripten_toolchain/link_wrapper.py")
source = wrapper.read_text()
marker = "# Re-write response file if needed."
assert source.count(marker) == 1
wrapper.write_text(source.replace(marker, """# MediaPipe host dependencies forward -pthread to this single-threaded probe.
serial_probe = any(arg.endswith('/cvval_pose_probe/pose_probe') for arg in param_file_args)
if serial_probe:
  param_file_args = [arg for arg in param_file_args if arg != '-pthread']

""" + marker).replace(
    "if any(' ' in a for a in param_file_args):",
    "if serial_probe or any(' ' in a for a in param_file_args):",
))

workspace = Path("WORKSPACE")
source = workspace.read_text()
for repository, patch in (
    ("pthreadpool", "pthreadpool-wasm.patch"),
    ("com_github_glog_glog", "glog-wasm.patch"),
):
    declaration = f'    name = "{repository}",\n'
    assert source.count(declaration) == 1
    source = source.replace(
        declaration,
        declaration + f'    patches = ["//cvval_pose_probe:{patch}"],\n    patch_args = ["-p1"],\n',
    )
workspace.write_text(source)

build = Path("third_party/BUILD")
source = build.read_text()
marker = '    name = "opencv",\n    actual = select({\n'
assert source.count(marker) == 1
build.write_text(source.replace(
    marker,
    marker + '        "//mediapipe:emscripten": "@cvval_wasm_opencv//:opencv",\n',
))
PYTHON
cat > cvval_pose_probe/BUILD <<'STAR'
load("@emsdk//emscripten_toolchain:wasm_rules.bzl", "wasm_cc_binary")

cc_binary(
    name = "pose_probe",
    srcs = ["pose_probe.cc"],
    linkopts = [
        "-sNODERAWFS=1",
        "-sALLOW_MEMORY_GROWTH=1",
        "-sMAXIMUM_MEMORY=268435456",
    ],
    deps = [
        "//mediapipe/framework/formats:image",
        "//mediapipe/framework/formats:image_frame",
        "//mediapipe/tasks/cc/vision/pose_landmarker:pose_landmarker",
    ],
)

wasm_cc_binary(name = "pose_probe_wasm", cc_target = ":pose_probe")
STAR
cp /pose_probe.cc cvval_pose_probe/pose_probe.cc
gpu_flags=(--define=MEDIAPIPE_DISABLE_GPU=1)
if [[ "$CVVAL_POSE_BUILD" == engine ]]; then
  sed -i 's/"-sNODERAWFS=1",/"-sSTANDALONE_WASM=1", "--no-entry",/' cvval_pose_probe/BUILD
elif [[ "$CVVAL_POSE_BUILD" == gpu ]]; then
  sed -i 's/"-sNODERAWFS=1",/"--no-entry", "-sMODULARIZE=1", "-sEXPORT_ES6=1", "-sENVIRONMENT=web,worker", "-sMAX_WEBGL_VERSION=2",/' cvval_pose_probe/BUILD
  gpu_flags=(--copt=-DCVVAL_POSE_GPU=1)
fi

/tmp/bazel --batch --output_base=/cache/output build --repository_cache=/cache/downloads \
  --show_progress_rate_limit=10 --noenable_bzlmod --incompatible_enable_cc_toolchain_resolution \
  "${gpu_flags[@]}" --jobs=4 //cvval_pose_probe:pose_probe_wasm

artifacts=bazel-bin/cvval_pose_probe
wasm=$(find -L "$artifacts" -maxdepth 2 -type f -name '*.wasm' -size +0c -print -quit)
test -n "$wasm"
if [[ "$CVVAL_POSE_BUILD" == engine ]]; then
  bash /collect-notices.sh /tmp/mediapipe /output/pose-engine-notices
  install -m 644 "$wasm" /output/pose-engine.wasm
  printf 'Wasm: %s\n' pose-engine.wasm
  exit
fi
launcher=$(find -L "$artifacts" -maxdepth 2 -type f -name '*.js' -size +0c -print -quit)
test -n "$launcher"
if [[ "$CVVAL_POSE_BUILD" == gpu ]]; then
  mkdir -p /output/gpu
  install -m 644 "$wasm" "/output/gpu/$(basename "$wasm")"
  install -m 644 "$launcher" "/output/gpu/$(basename "$launcher" .js).mjs"
  exit
fi
install -m 644 "$wasm" /output/
install -m 644 "$launcher" "/output/$(basename "$launcher" .js).cjs"
printf 'Wasm: %s\nNode launcher: %s\n' "$(basename "$wasm")" "$(basename "$launcher" .js).cjs"
CONTAINER
