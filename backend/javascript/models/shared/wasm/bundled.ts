import type { ModelResultType } from '../contract';
import { MANIFEST_LIMIT } from '../validation';
import { readWasmManifest, type WasmManifest } from './package';

export const BUNDLED_ENGINE_INDEX = 'v2/shared-engines.json';

export function readBundledEngineIndex(source: string | undefined) {
  if (source === undefined) return new Set<string>();
  if (new TextEncoder().encode(source).byteLength > MANIFEST_LIMIT) throw new Error('Oversized bundled engine index');
  const hashes: unknown = JSON.parse(source);
  if (!Array.isArray(hashes) || !hashes.every(hash => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash))) {
    throw new Error('Invalid bundled engine index');
  }
  return new Set<string>(hashes);
}

export function bundledWasmAsset(manifest: WasmManifest, asset: string, engines: ReadonlySet<string>) {
  if (asset === manifest.engine?.cpu || asset === manifest.engine?.gpu?.path) {
    const hash = manifest.files.find(file => file.path === asset)?.sha256;
    if (hash && engines.has(hash)) return `v2/engines/${hash}.wasm`;
  }
  return `v2/${manifest.id}/${asset}`;
}

export function readBundledWasmManifest(source: string, id: string, resultType: ModelResultType) {
  if (new TextEncoder().encode(source).byteLength > MANIFEST_LIMIT) throw new Error('Oversized bundled model manifest');
  const manifest = readWasmManifest(JSON.parse(source));
  if (manifest.id !== id || manifest.resultType !== resultType) {
    throw new Error(`Unexpected bundled model manifest: ${id}`);
  }
  return manifest;
}
