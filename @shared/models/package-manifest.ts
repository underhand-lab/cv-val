import type { PackageManifest } from './contract';
import { readManifest, validateEntrypoint } from './validation';
import { compileBackend } from './wasm/module';
import { readWasmManifest } from './wasm/package';

export function readPackageManifest(json: string): PackageManifest {
  const data = JSON.parse(json);
  return data?.schemaVersion === 2 ? readWasmManifest(data) : readManifest(json);
}

export async function validatePackageEntrypoint(
  manifest: PackageManifest,
  readText: (path: string) => Promise<string>,
  readBytes: (path: string) => Promise<Uint8Array<ArrayBuffer>>,
) {
  if (manifest.schemaVersion === 2) {
    await compileBackend(await readBytes(manifest.backend.path));
  } else {
    await validateEntrypoint(manifest, () => readText(manifest.entrypoint));
  }
}
