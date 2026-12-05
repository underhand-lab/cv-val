import type { VerifiedWasmPackage } from './package';
import { instantiateEngine, OUTPUT_LIMIT, type EngineHost } from './module';
import { checkResult } from './result';

type Backend = {
  memory: WebAssembly.Memory;
  cv_alloc(length: number): number;
  cv_free(pointer: number, length: number): void;
  cv_init(pointer: number, length: number): number;
  cv_process(pointer: number, length: number, width: number, height: number, timestampMs: number): number;
  cv_output_ptr(): number;
  cv_output_len(): number;
  cv_reset?(): number;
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

export type GpuHostFactory = (capability: string) => EngineHost | undefined;

export async function createInstance(model: VerifiedWasmPackage, gpuHost?: GpuHostFactory, rawResult = false) {
  const capability = model.manifest.engine?.gpu?.capability;
  const host = model.gpuEngine && capability ? gpuHost?.(capability) : undefined;
  if (!host) return createBackendInstance(model, undefined, rawResult);
  try {
    return await createBackendInstance(model, host, rawResult);
  } catch (gpuError) {
    try { host.dispose?.(); } catch { /* Preserve the GPU initialization error. */ }
    try {
      return await createBackendInstance(model, undefined, rawResult);
    } catch (cpuError) {
      throw new Error(`Wasm GPU engine initialization failed (${message(gpuError)}); CPU fallback failed (${message(cpuError)})`, { cause: cpuError });
    }
  }
}

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function createBackendInstance({ manifest, module, assets, engine, gpuEngine }: VerifiedWasmPackage, host?: EngineHost, rawResult = false) {
  let backend: Backend;
  let allowAssets = false;
  let timestamp = -1;
  function view(pointer: number, length: number) {
    return memoryView(backend.memory, pointer, length);
  }
  function memoryView(memory: WebAssembly.Memory, pointer: number, length: number) {
    const buffer = memory.buffer;
    if (!Number.isInteger(pointer) || !Number.isInteger(length) || pointer < 0 || length < 0 ||
        pointer > buffer.byteLength || length > buffer.byteLength - pointer) throw new Error('Invalid Wasm memory range');
    return new Uint8Array(buffer, pointer, length);
  }
  function find(pathPointer: number, pathLength: number) {
    if (!allowAssets || pathLength < 1 || pathLength > 240) return;
    return assets.get(decoder.decode(view(pathPointer, pathLength)));
  }
  const selected = host ? gpuEngine : engine;
  const linked = selected && manifest.engine ? await instantiateEngine(selected, manifest.engine.functions, true, host) : undefined;
  const instance = await WebAssembly.instantiate(module, { cvval_engine: linked?.bindings ?? {}, cvval: {
    engine_is_gpu() { return host ? 1 : 0; },
    engine_write(source: number, destination: number, length: number) {
      try {
        if (!linked?.memory || !allowAssets) return -1;
        memoryView(linked.memory, destination, length).set(view(source, length));
        return length;
      } catch { return -1; }
    },
    engine_read(source: number, destination: number, length: number) {
      try {
        if (!linked?.memory || !allowAssets) return -1;
        view(destination, length).set(memoryView(linked.memory, source, length));
        return length;
      } catch { return -1; }
    },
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

  function readOutput(status: number, empty: boolean): unknown {
    if (status !== 0 && status !== 1) throw new Error('Invalid Wasm status');
    const outputLength = backend.cv_output_len();
    if (outputLength < 0 || outputLength > OUTPUT_LIMIT) throw new Error('Invalid Wasm output size');
    if (status === 0 && empty) {
      if (outputLength !== 0) throw new Error('Unexpected Wasm initialization or reset output');
      return;
    }
    const result = JSON.parse(decoder.decode(view(backend.cv_output_ptr(), outputLength)));
    if (status === 1) {
      if (typeof result?.code !== 'string' || typeof result?.message !== 'string') throw new Error('Invalid Wasm error output');
      throw new Error(result.code + ': ' + result.message);
    }
    return result;
  }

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
      return readOutput(status, initialize);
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
    throw new Error(`Wasm backend initialization failed: ${message(error)}`, { cause: error });
  }

  return {
    begin() {
      if (manifest.backend.reuse === 'reset') {
        if (!backend.cv_reset) throw new Error('Missing Wasm reset function');
        readOutput(backend.cv_reset(), true);
      } else if (manifest.backend.reuse !== 'stateless') {
        throw new Error('Wasm backend does not support reuse');
      }
      timestamp = -1;
    },
    memoryBytes() { return backend.memory.buffer.byteLength + (linked?.memory?.buffer.byteLength ?? 0); },
    process({ pixels, width, height, timestampMs }: WasmFrame) {
      if (!(pixels instanceof Uint8Array) || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
          width < 1 || height < 1 || pixels.byteLength > MAX_FRAME_BYTES || width * height * 3 !== pixels.byteLength ||
          !Number.isFinite(timestampMs) || timestampMs < 0 || timestampMs <= timestamp) throw new Error('Invalid Wasm frame');
      let result: unknown;
      try {
        result = call(pixels, (pointer, length) => backend.cv_process(pointer, length, width, height, timestampMs));
      } catch (error) {
        throw new Error(`Wasm backend frame processing failed at ${timestampMs} ms: ${message(error)}`, { cause: error });
      }
      if (!rawResult) checkResult(result, manifest.resultType, width, height);
      timestamp = timestampMs;
      return result;
    },
    dispose() { try { backend.cv_dispose(); } finally { host?.dispose?.(); } },
  };
}
