import { cp, rm } from 'node:fs/promises';
import path from 'node:path';

export async function copyCliRuntimes(directory) {
  const onnx = path.resolve('node_modules/onnxruntime-web/dist');
  await Promise.all([
    cp(path.join(onnx, 'ort-wasm-simd-threaded.mjs'), path.join(directory, 'ort-wasm-simd-threaded.mjs')),
    cp(path.join(onnx, 'ort-wasm-simd-threaded.wasm'), path.join(directory, 'ort-wasm-simd-threaded.wasm')),
    cp('@packages/cv-val/cli/native/pose-worker.py', path.join(directory, 'pose-worker.py')),
    rm(path.join(directory, 'browser'), { recursive: true, force: true }),
  ]);
}
