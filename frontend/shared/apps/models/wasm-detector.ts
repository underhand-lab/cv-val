import { Capacitor } from '@capacitor/core';
import type { InstalledModel } from '../../../../backend/javascript/models/shared/contract';
import { createBrowserWasmWorker } from '@shared/models/wasm/browser';
import { loadInstalledWasm } from '../../../../backend/javascript/models/shared/wasm/load-installed';
import { verifyAssetHash } from '../../../../backend/javascript/models/shared/wasm/compile-package';
import { engineAssetKeys, readEngine } from './storage/engine-files';
import { WasmSessionCache } from '../../../../backend/javascript/models/shared/wasm/cache';

const sessions = new WasmSessionCache();
export function invalidateBrowserWasmModels() { return sessions.clear(); }
import type { EngineResults } from './engine-contract';

export function createWasmDetector(manifest: NonNullable<InstalledModel['wasm']>, asset: (path: string) => string, bundled = false) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  const cancellation = new AbortController();
  let session: Awaited<ReturnType<typeof sessions.acquire>>;
  let index = 0;
  return {
    cancel() { cancellation.abort(new Error('Processing cancelled')); },
    async initialize() {
      const keys = bundled ? engineAssetKeys(manifest) : undefined;
      const load = () => loadInstalledWasm(manifest, async path => {
        try {
          const key = keys?.get(path);
          if (key) {
            const file = manifest.files.find(file => file.path === path)!;
            const shared = await readEngine(key).then(async blob => {
              const bytes = new Uint8Array(await blob.arrayBuffer());
              if (bytes.byteLength !== file.size) return;
              await verifyAssetHash(file, bytes);
              return bytes;
            }).catch(() => undefined);
            cancellation.signal.throwIfAborted();
            if (shared) return shared;
          }
          const response = await fetch(asset(path), { signal: cancellation.signal });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return new Uint8Array(await response.arrayBuffer());
        } catch (error) {
          cancellation.signal.throwIfAborted();
          const message = error instanceof Error ? error.message : String(error);
          throw new Error(`Could not load model asset ${path}: ${message}`, { cause: error });
        }
      });
      session = await sessions.acquire(manifest, load, () => createBrowserWasmWorker(Capacitor.isNativePlatform()), cancellation.signal);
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
