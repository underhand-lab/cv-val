#!/usr/bin/env bash
set -euo pipefail

mediapipe="${1:?MediaPipe source directory required}"
output="${2:?Output directory required}"
external=/cache/output/external
opencv=/cache/opencv-src-3.4.11
emscripten="$external/emscripten_bin_linux/emscripten"
mkdir -p "$output"

copy() {
  install -m 644 "$1" "$output/$2.txt"
}

copy "$mediapipe/LICENSE" mediapipe
if [[ -f "$mediapipe/NOTICE" ]]; then copy "$mediapipe/NOTICE" mediapipe-notice; fi
copy "$external/XNNPACK/LICENSE" xnnpack
copy "$external/com_github_gflags_gflags/COPYING.txt" gflags
copy "$external/com_github_glog_glog/COPYING" glog
copy "$external/com_google_absl/LICENSE" abseil
copy "$external/com_google_protobuf/LICENSE" protobuf
copy "$external/com_google_protobuf/third_party/utf8_range/LICENSE" utf8-range
copy "$external/cpuinfo/LICENSE" cpuinfo
copy "$external/farmhash_archive/COPYING" farmhash
copy "$external/fft2d/readme.txt" fft2d
copy "$external/fft2d/readme2d.txt" fft2d-readme2d
copy "$external/flatbuffers/LICENSE" flatbuffers
copy "$external/org_tensorflow/LICENSE" tensorflow
copy "$external/pthreadpool/LICENSE" pthreadpool
copy "$external/ruy/LICENSE" ruy
copy "$external/zlib/LICENSE" zlib
copy "$external/eigen_archive/COPYING.MPL2" eigen-mpl2
copy "$external/eigen_archive/COPYING.BSD" eigen-bsd
copy "$external/eigen_archive/COPYING.MINPACK" eigen-minpack
copy "$external/eigen_archive/COPYING.APACHE" eigen-apache
copy "$opencv/LICENSE" opencv
copy "$opencv/3rdparty/libjpeg-turbo/LICENSE.md" opencv-libjpeg-turbo
copy "$opencv/3rdparty/libjpeg-turbo/README.ijg" opencv-libjpeg-ijg
copy "$opencv/3rdparty/libpng/LICENSE" opencv-libpng
copy "$opencv/3rdparty/libtiff/COPYRIGHT" opencv-libtiff
copy "$opencv/3rdparty/quirc/LICENSE" opencv-quirc
copy "$opencv/3rdparty/zlib/README" opencv-zlib
copy "$emscripten/LICENSE" emscripten
copy "$emscripten/system/lib/libc/musl/COPYRIGHT" musl
for component in compiler-rt libcxx libcxxabi libunwind; do
  copy "$emscripten/system/lib/$component/LICENSE.TXT" "$component"
done
