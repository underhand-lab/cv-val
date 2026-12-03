import { copyNativeVideo } from './copy-native-video.mjs';
import { cp, rm } from 'node:fs/promises';
import path from 'node:path';

export async function copyCliRuntimes(directory) {
  const onnx = path.resolve('node_modules/onnxruntime-web/dist');
  const ffmpeg = path.resolve('node_modules/@ffmpeg/core/dist/umd');
  await Promise.all([
    copyNativeVideo(directory),
    cp(path.join(ffmpeg, 'ffmpeg-core.js'), path.join(directory, 'ffmpeg-core.cjs')),
    cp(path.join(ffmpeg, 'ffmpeg-core.wasm'), path.join(directory, 'ffmpeg-core.wasm')),
    cp('scripts/ffmpeg-worker.cjs', path.join(directory, 'ffmpeg-worker.cjs')),
    cp(path.join(onnx, 'ort-wasm-simd-threaded.mjs'), path.join(directory, 'ort-wasm-simd-threaded.mjs')),
    cp(path.join(onnx, 'ort-wasm-simd-threaded.wasm'), path.join(directory, 'ort-wasm-simd-threaded.wasm')),
    rm(path.join(directory, 'browser'), { recursive: true, force: true }),
  ]);
}
