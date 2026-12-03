import type { WasmManifest } from './package';
import { compileBackend, validateEngineLink, validateGpuEngineLink } from './module';

const compilingEngines = new Map<string, Promise<WebAssembly.Module>>();
let cachedEngine: { hash: string; module: WebAssembly.Module } | undefined;

export async function verifyAssetHash(file: WasmManifest['files'][number], bytes: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  if (hash !== file.sha256) throw new Error(`Asset hash mismatch: ${file.path}`);
}

function compileEngine(hash: string, bytes: Uint8Array<ArrayBuffer>) {
  if (cachedEngine?.hash === hash) return cachedEngine.module;
  const pending = compilingEngines.get(hash);
  if (pending) return pending;
  const compilation = WebAssembly.compile(bytes).then(module => {
    cachedEngine = { hash, module };
    return module;
  }).finally(() => compilingEngines.delete(hash));
  compilingEngines.set(hash, compilation);
  return compilation;
}

export async function compilePackage(manifest: WasmManifest, assets: Map<string, Uint8Array<ArrayBuffer>>) {
  const bridge = assets.get(manifest.backend.path)!;
  assets.delete(manifest.backend.path);
  if (!manifest.engine) {
    return { manifest, module: await compileBackend(bridge, manifest.backend.reuse), assets, engine: undefined, gpuEngine: undefined };
  }
  const { cpu, gpu, functions } = manifest.engine;
  const engineBytes = assets.get(cpu)!;
  const hash = manifest.files.find(file => file.path === cpu)!.sha256;
  const link = await validateEngineLink(bridge, engineBytes, functions, manifest.backend.reuse,
    compileEngine(hash, engineBytes));
  assets.delete(cpu);
  let gpuEngine: WebAssembly.Module | undefined;
  if (gpu) {
    gpuEngine = await validateGpuEngineLink(link.bridge, bridge, assets.get(gpu.path)!, functions, manifest.backend.reuse);
    assets.delete(gpu.path);
  }
  return { manifest, module: link.bridge, assets, engine: link.engine, gpuEngine };
}
