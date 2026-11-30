import { Capacitor } from '@capacitor/core';
import type { InstalledModel } from '@shared/models/contract';
import { createBrowserWasmWorker } from '@shared/models/wasm/browser';
import { loadInstalledWasm } from '@shared/models/wasm/load-installed';
import { runWasmModel } from '@shared/models/wasm/runner';
import type { EngineResults } from './engine-contract';

export function createWasmDetector(manifest: NonNullable<InstalledModel['wasm']>, asset: (path: string) => string) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  const cancellation = new AbortController();
  let session: Awaited<ReturnType<typeof runWasmModel>>;
  let index = 0;
  return {
    cancel() { cancellation.abort(new Error('Processing cancelled')); },
    async initialize() {
      const model = await loadInstalledWasm(manifest, async path => {
        const response = await fetch(asset(path), { signal: cancellation.signal });
        if (!response.ok) throw new Error(`Could not load installed asset: ${path}`);
        return new Uint8Array(await response.arrayBuffer());
      });
      session = await runWasmModel(model, () => createBrowserWasmWorker(Capacitor.isNativePlatform()), { signal: cancellation.signal });
    },
    async process(image: ImageBitmap, timestampMs?: number) {
      const { width, height } = image;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      context.clearRect(0, 0, width, height);
      context.drawImage(image, 0, 0);
      const rgba = context.getImageData(0, 0, width, height).data;
      const pixels = new Uint8Array(width * height * 3);
      for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
        pixels[j] = rgba[i]; pixels[j + 1] = rgba[i + 1]; pixels[j + 2] = rgba[i + 2];
      }
      return await session.process({ pixels, width, height, timestampMs: timestampMs ?? index++ }) as EngineResults[keyof EngineResults];
    },
    async dispose() { await session?.dispose(); },
  };
}
