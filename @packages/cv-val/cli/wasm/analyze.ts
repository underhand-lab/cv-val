import { readFile } from 'node:fs/promises';
import { loadInstalledWasm } from '@shared/models/wasm/load-installed';
import type { WasmManifest } from '@shared/models/wasm/package';
import { runWasmModel } from '@shared/models/wasm/runner';
import { createNodeWasmWorker } from './node';
import { analyzeFrames } from '../native/analyze-frames';

export async function analyzeWasm(
  inputPath: string, manifest: WasmManifest, asset: (path: string) => string,
  worker: URL, limit?: number, signal?: AbortSignal, progress?: (current: number) => void,
) {
  return analyzeFrames(inputPath, manifest.id, async () => {
    const model = await loadInstalledWasm(manifest, async path => Uint8Array.from(await readFile(asset(path))));
    return runWasmModel(model, () => createNodeWasmWorker(worker), { signal });
  }, limit, signal, progress);
}
