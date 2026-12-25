import { nativeOnlyFiles, type WasmManifest } from './package';
import { compilePackage, verifyAssetHash } from './compile-package';

export async function loadInstalledWasm(manifest: WasmManifest, read: (path: string) => Promise<Uint8Array<ArrayBuffer>>) {
  const assets = new Map<string, Uint8Array<ArrayBuffer>>();
  const skipped = nativeOnlyFiles(manifest);
  for (const file of manifest.files) {
    if (skipped.has(file.path)) continue;
    const source = await read(file.path);
    const bytes = manifest.engine ? Uint8Array.from(source) : source;
    if (bytes.byteLength !== file.size) throw new Error(`Invalid installed asset: ${file.path}`);
    if (manifest.engine) await verifyAssetHash(file, bytes);
    assets.set(file.path, bytes);
  }
  return compilePackage(manifest, assets);
}
