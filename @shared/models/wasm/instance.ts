import type { VerifiedWasmPackage } from './package';
import { OUTPUT_LIMIT } from './module';
import { checkResult } from './result';

type Backend = {
  memory: WebAssembly.Memory;
  cv_alloc(length: number): number;
  cv_free(pointer: number, length: number): void;
  cv_init(pointer: number, length: number): number;
  cv_process(pointer: number, length: number, width: number, height: number, timestampMs: number): number;
  cv_output_ptr(): number;
  cv_output_len(): number;
  cv_dispose(): void;
};

export interface WasmFrame {
  pixels: Uint8Array;
  width: number;
  height: number;
  timestampMs: number;
}

const decoder = new TextDecoder('utf-8', { fatal: true });
const MAX_FRAME_BYTES = 64 * 1024 * 1024;

export async function createInstance({ manifest, module, assets }: VerifiedWasmPackage) {
  let backend: Backend;
  let allowAssets = false;
  let timestamp = -1;
  function view(pointer: number, length: number) {
    const buffer = backend.memory.buffer;
    if (!Number.isInteger(pointer) || !Number.isInteger(length) || pointer < 0 || length < 0 ||
        pointer > buffer.byteLength || length > buffer.byteLength - pointer) throw new Error('Invalid Wasm memory range');
    return new Uint8Array(buffer, pointer, length);
  }
  function find(pathPointer: number, pathLength: number) {
    if (!allowAssets || pathLength < 1 || pathLength > 240) return;
    return assets.get(decoder.decode(view(pathPointer, pathLength)));
  }
  const instance = await WebAssembly.instantiate(module, { cvval: {
    asset_size(pointer: number, length: number) {
      try { return find(pointer, length)?.byteLength ?? -1; } catch { return -1; }
    },
    asset_read(pointer: number, pathLength: number, offset: number, dest: number, length: number) {
      try {
        const asset = find(pointer, pathLength);
        if (!asset || offset < 0 || length < 0 || offset > asset.byteLength || length > asset.byteLength - offset) return -1;
        view(dest, length).set(asset.subarray(offset, offset + length));
        return length;
      } catch { return -1; }
    },
  } });
  backend = instance.exports as unknown as Backend;

  function call(input: Uint8Array, execute: (ptr: number, len: number) => number, initialize = false): unknown {
    const length = input.byteLength;
    const pointer = backend.cv_alloc(length);
    if (!pointer) throw new Error('Wasm allocation failed');
    try {
      view(pointer, length).set(input);
      allowAssets = true;
      let status: number;
      try {
        status = execute(pointer, length);
      } finally {
        allowAssets = false;
      }
      if (status !== 0 && status !== 1) throw new Error('Invalid Wasm status');
      const outputLength = backend.cv_output_len();
      if (outputLength < 0 || outputLength > OUTPUT_LIMIT) throw new Error('Invalid Wasm output size');
      if (status === 0 && initialize) {
        if (outputLength !== 0) throw new Error('Unexpected Wasm initialization output');
        return;
      }
      const bytes = view(backend.cv_output_ptr(), outputLength);
      const result = JSON.parse(decoder.decode(bytes));
      if (status === 1) {
        if (typeof result?.code !== 'string' || typeof result?.message !== 'string') throw new Error('Invalid Wasm error output');
        throw new Error(`${result.code}: ${result.message}`);
      }
      return result;
    } finally {
      backend.cv_free(pointer, length);
    }
  }

  try {
    const { model, config, resultType } = manifest;
    const input = new TextEncoder().encode(JSON.stringify({ model, config, resultType }));
    call(input, (pointer, length) => backend.cv_init(pointer, length), true);
  } catch (error) {
    try { backend.cv_dispose(); } catch { /* Preserve the initialization error. */ }
    throw error;
  }

  return {
    process({ pixels, width, height, timestampMs }: WasmFrame) {
      if (!(pixels instanceof Uint8Array) || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
          width < 1 || height < 1 || pixels.byteLength > MAX_FRAME_BYTES || width * height * 3 !== pixels.byteLength ||
          !Number.isFinite(timestampMs) || timestampMs < 0 || timestampMs <= timestamp) throw new Error('Invalid Wasm frame');
      const result = call(pixels, (pointer, length) => backend.cv_process(pointer, length, width, height, timestampMs));
      checkResult(result, manifest.resultType, width, height);
      timestamp = timestampMs;
      return result;
    },
    dispose() { backend.cv_dispose(); },
  };
}
