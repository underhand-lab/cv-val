import type { WasmSessionCache } from '@shared/models/wasm/cache';
import type { FrameCache } from '../native/frame-cache';
import { readFile } from 'node:fs/promises';
import { loadInstalledWasm } from '@shared/models/wasm/load-installed';
import type { WasmManifest } from '@shared/models/wasm/package';
import { runWasmModel } from '@shared/models/wasm/runner';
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
