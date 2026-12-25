#!/usr/bin/env bash
# Builds the pose pre- and post-processing engine that leaves inference to the host.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
scripts="$root/scripts/model-packages"
output="${1:-$root/out/pose-onnx/pose-onnx-engine.wasm}"

if [[ -e "$output" ]]; then
  echo "ONNX engine already exists: $output" >&2
  exit 1
fi

mkdir -p "$(dirname "$output")"
directory="$(cd "$(dirname "$output")" && pwd)"
name="$(basename "$output")"

docker run --rm --platform linux/amd64 \
  --mount "type=bind,source=$scripts,target=/sources,readonly" \
  --mount "type=bind,source=$directory,target=/output" \
  emscripten/emsdk:4.0.6 em++ -std=c++17 -O2 --no-entry -DCVVAL_POSE_ONNX \
  /sources/pose-webgl-engine.cc /sources/pose-onnx-executor.cc \
  -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=134217728 -sINITIAL_MEMORY=33554432 \
  -sABORTING_MALLOC=0 -sFILESYSTEM=0 -o "/output/$name"

printf '%s\n' "$output"
