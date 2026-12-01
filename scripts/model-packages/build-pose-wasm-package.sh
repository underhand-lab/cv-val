#!/usr/bin/env bash
set -euo pipefail

export LC_ALL=C

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
probe="$root/out/pose-wasm-probe"
engine="${1:-$probe/pose-engine.wasm}"
output="${2:-$probe/package-cpu}"
notices="${3:-$(dirname "$engine")/pose-engine-notices}"
variant="${4:-lite}"
gpu_engine="${5:-}"
gpu_atlas_dir="${6:-}"
case "$variant" in
  lite) label=Lite ;;
  full) label=Full ;;
  heavy) label=Heavy ;;
  *) echo "Unknown Pose Landmarker variant: $variant" >&2; exit 1 ;;
esac
model="$root/public/external/models/mediapipe/pose_landmarker_$variant.task"
test -s "$engine"
test -s "$model"
test -s "$notices/mediapipe.txt"
test -s "$notices/emscripten.txt"
bridge_flags=()
if [[ -n "$gpu_engine" || -n "$gpu_atlas_dir" ]]; then
  if [[ -z "$gpu_engine" || -z "$gpu_atlas_dir" ]]; then
    echo "WebGL packaging requires a GPU engine and its atlas directory" >&2
    exit 1
  fi
  test -s "$gpu_engine"
  test -s "$gpu_atlas_dir/pose_detector-0-0.rgba32f"
  test -s "$gpu_atlas_dir/pose_landmarks_detector-0-0.rgba32f"
  bridge_flags=(-DCVVAL_POSE_DUAL_ENGINE)
fi
if [[ -e "$output" ]]; then
  echo "Package destination already exists: $output" >&2
  exit 1
fi

mkdir -p "$(dirname "$output")"
stage="$(mktemp -d "$output.stage.XXXXXX")"
stage="$(cd "$stage" && pwd)"
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/assets"
docker run --rm --platform linux/amd64 \
  --mount "type=bind,source=$root/scripts/model-packages/pose-wasm-bridge.c,target=/bridge.c,readonly" \
  --mount "type=bind,source=$stage/assets,target=/assets" \
  emscripten/emsdk:4.0.6 /emsdk/upstream/bin/clang --target=wasm32 -O2 \
  ${bridge_flags[@]+"${bridge_flags[@]}"} -nostdlib -ffreestanding -fno-builtin -Wl,--no-entry -Wl,--export-memory \
  -Wl,--max-memory=134217728 -o /assets/backend.wasm /bridge.c

cp "$engine" "$stage/assets/pose-engine.wasm"
cp "$model" "$stage/assets/pose_landmarker.task"
if [[ -n "$gpu_engine" ]]; then
  cp "$gpu_engine" "$stage/assets/pose-webgl-engine.wasm"
  cat "$gpu_atlas_dir"/pose_detector-0-?.rgba32f "$gpu_atlas_dir"/pose_landmarks_detector-0-?.rgba32f \
    > "$stage/assets/pose-webgl-atlas.bin"
fi
mkdir "$stage/assets/licenses"
cp "$notices/"*.txt "$stage/assets/licenses/"
cat > "$stage/assets/licenses/pose-$variant.txt" <<NOTICE
MediaPipe Pose Landmarker $label and the BlazePose GHUM landmark model
Google and the MediaPipe contributors
Apache License, Version 2.0 (see mediapipe.txt)
Model card:
https://developers.google.com/ml-kit/images/vision/pose-detection/pose_model_card.pdf

Engine source: MediaPipe v0.10.32 (8317ba78778738ba90a521e7e4580a2ba0129c81).
The CV-Val build adds an RGB frame reactor and a separate package ABI bridge.
NOTICE
node "$root/docs/model-packages/examples/make-wasm-manifest.mjs" \
  "$stage" "mediapipe-pose-$variant" pose assets/pose_landmarker.task |
  node --input-type=module -e '
    import { readFileSync } from "node:fs";
    const manifest = JSON.parse(readFileSync(0, "utf8"));
    manifest.label = `MediaPipe Pose ${process.argv[1]}`;
    manifest.backend.reuse = "reset";
    manifest.engine = {
      abiVersion: 1,
      cpu: "assets/pose-engine.wasm",
      functions: ["pose_alloc", "pose_free", "pose_init", "pose_reset",
                  "pose_process", "pose_output", "pose_dispose"],
    };
    if (process.argv[2]) {
      manifest.engine.gpu = { path: "assets/pose-webgl-engine.wasm", capability: "webgl2-rgba32f-v2" };
    }
    console.log(JSON.stringify(manifest, null, 2));
  ' "$label" "$gpu_engine" > "$stage/manifest.json"
mv "$stage" "$output"
printf '%s\n' "$output"
