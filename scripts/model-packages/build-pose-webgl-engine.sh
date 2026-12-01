#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
scripts="$root/scripts/model-packages"
output="${1:-$root/out/pose-wasm-probe/webgl-engine}"
variant="${2:-lite}"
case "$variant" in
  lite|full|heavy) ;;
  *) echo "Unknown Pose Landmarker variant: $variant" >&2; exit 1 ;;
esac
model="$root/public/external/models/mediapipe/pose_landmarker_$variant.task"

if [[ -e "$output" ]]; then
  echo "WebGL build destination already exists: $output" >&2
  exit 1
fi

mkdir -p "$(dirname "$output")"
stage="$(mktemp -d "$output.stage.XXXXXX")"
stage="$(cd "$stage" && pwd)"
trap 'rm -rf "$stage"' EXIT

PYTHONDONTWRITEBYTECODE=1 python3 "$scripts/inspect-pose-operators.py" "$model" \
  --texture-schedule --atlas-dir "$stage/atlas" > "$stage/graph.json"
node "$scripts/generate-pose-webgl-graph.mjs" "$stage/graph.json" "$stage/pose-webgl-graph.h"

docker run --rm --platform linux/amd64 \
  --mount "type=bind,source=$scripts,target=/sources,readonly" \
  --mount "type=bind,source=$stage,target=/stage" \
  emscripten/emsdk:4.0.6 em++ -std=c++17 -O2 --no-entry -I/stage \
  /sources/pose-webgl-engine.cc /sources/pose-webgl-executor.cc \
  -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=134217728 -sINITIAL_MEMORY=33554432 \
  -sABORTING_MALLOC=0 -sFILESYSTEM=0 -o /stage/pose-webgl-engine.wasm

mv "$stage" "$output"
printf '%s\n' "$output"
