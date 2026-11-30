import type { WasmManifest } from './package';
import { compileBackend } from './module';

export async function loadInstalledWasm(manifest: WasmManifest, read: (path: string) => Promise<Uint8Array<ArrayBuffer>>) {
  const assets = new Map<string, Uint8Array<ArrayBuffer>>();
  for (const file of manifest.files) {
    const bytes = await read(file.path);
    if (bytes.byteLength !== file.size) throw new Error(`Invalid installed asset: ${file.path}`);
    assets.set(file.path, bytes);
  }
  const module = await compileBackend(assets.get(manifest.backend.path)!);
  assets.delete(manifest.backend.path);
  return { manifest, module, assets };
}
