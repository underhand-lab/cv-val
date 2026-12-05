import type { WasmSessionCache } from '../../../../models/shared/wasm/cache';
import type { FrameCache } from '../native/frame-cache';
import { readFile } from 'node:fs/promises';
import { loadInstalledWasm } from '../../../../models/shared/wasm/load-installed';
import type { WasmManifest } from '../../../../models/shared/wasm/package';
import { runWasmModel } from '../../../../models/shared/wasm/runner';
import { createNodeWasmWorker } from './node';
import { analyzeFrames } from '../native/analyze-frames';

export async function analyzeWasm(
  inputPath: string, manifest: WasmManifest, asset: (path: string) => string,
  worker: URL, limit?: number, signal?: AbortSignal, progress?: (current: number) => void, cache?: FrameCache, sessions?: WasmSessionCache,
) {
  return analyzeFrames(inputPath, manifest.id, async () => {
    const load = () => loadInstalledWasm(manifest, async path => Uint8Array.from(await readFile(asset(path))));
    const create = () => createNodeWasmWorker(worker);
    return sessions ? sessions.acquire(manifest, load, create, signal) : runWasmModel(await load(), create, { signal });
  }, limit, signal, progress, cache);
}
