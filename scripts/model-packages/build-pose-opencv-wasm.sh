#!/usr/bin/env bash
set -euo pipefail

version=3.4.11
sha256=10898a0268d8f8cbaf0354ddd1d9de6abaac84e3d9a6c9754f56a0aa3383d73b
install_root=/cache/opencv-3.4.11-emscripten-4.0.6-serial
if test -f "$install_root/BUILD.bazel"; then
  touch "$install_root/WORKSPACE"
  exit 0
fi

source_root=/cache/opencv-src-3.4.11
archive=/cache/opencv-3.4.11.tar.gz
if ! test -f "$archive"; then
  curl -fsSL --max-time 180 "https://codeload.github.com/opencv/opencv/tar.gz/refs/tags/$version" -o "$archive.tmp"
  printf '%s  %s\n' "$sha256" "$archive.tmp" | sha256sum -c -
  mv "$archive.tmp" "$archive"
fi
printf '%s  %s\n' "$sha256" "$archive" | sha256sum -c -
mkdir -p "$source_root"
tar -xf "$archive" --strip-components=1 -C "$source_root"

# OpenCV applies -pthread to UNIX toolchains even when its parallel backend is disabled.
python3 - "$source_root/cmake/OpenCVCompilerOptions.cmake" <<'PYTHON'
from pathlib import Path
import sys

path = Path(sys.argv[1])
source = path.read_text()
condition = "if(UNIX AND NOT ANDROID AND NOT (APPLE AND CV_CLANG)) # TODO"
assert source.count(condition) == 1
path.write_text(source.replace(condition, "if(UNIX AND NOT EMSCRIPTEN AND NOT ANDROID AND NOT (APPLE AND CV_CLANG))"))
dispatch = path.parent.parent / "modules/core/include/opencv2/core/cv_cpu_dispatch.h"
source = dispatch.read_text()
guard = "#ifdef __EMSCRIPTEN__\n#  define CV_WASM_SIMD 1"
assert source.count(guard) == 1
dispatch.write_text(source.replace(guard, "#if defined(__EMSCRIPTEN__) && defined(__wasm_simd128__)\n#  define CV_WASM_SIMD 1"))

PYTHON

emcmake cmake -S "$source_root" -B /cache/opencv-build-3.4.11 \
  -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$install_root" \
  -DBUILD_LIST=calib3d,core,features2d,highgui,imgcodecs,imgproc,video,videoio \
  -DBUILD_SHARED_LIBS=OFF -DBUILD_TESTS=OFF -DBUILD_PERF_TESTS=OFF -DBUILD_EXAMPLES=OFF \
  -DBUILD_PROTOBUF=OFF -DBUILD_opencv_apps=OFF -DBUILD_opencv_python2=OFF -DBUILD_opencv_python3=OFF \
  -DBUILD_JPEG=ON -DBUILD_PNG=ON -DBUILD_ZLIB=ON -DBUILD_TIFF=ON \
  -DWITH_FFMPEG=OFF -DWITH_GSTREAMER=OFF -DWITH_GTK=OFF -DWITH_OPENCL=OFF \
  -DWITH_IPP=OFF -DWITH_ITT=OFF -DWITH_EIGEN=OFF -DWITH_PTHREADS_PF=OFF -DWITH_PTHREADS=OFF \
  -DWITH_OPENEXR=OFF -DWITH_JASPER=OFF -DWITH_WEBP=OFF -DWITH_V4L=OFF
cmake --build /cache/opencv-build-3.4.11 --parallel 4
cmake --install /cache/opencv-build-3.4.11

test -f "$install_root/include/opencv2/core/version.hpp"
test -f "$install_root/lib/libopencv_core.a"
test -f "$install_root/lib/libopencv_imgproc.a"
touch "$install_root/WORKSPACE"
cat > "$install_root/BUILD.bazel" <<'STAR'
cc_library(
    name = "opencv",
    srcs = glob(["lib/libopencv_*.a", "share/OpenCV/3rdparty/lib/*.a"]),
    hdrs = glob(["include/**/*.h", "include/**/*.hpp"]),
    includes = ["include"],
    linkstatic = True,
    visibility = ["//visibility:public"],
)
STAR
