import type { PackageManifest } from './contract';
import { readManifest, validateEntrypoint } from './validation';
import { compileBackend, validateEngineLink } from './wasm/module';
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
    const bridge = await readBytes(manifest.backend.path);
    if (manifest.engine) {
      const { cpu, functions } = manifest.engine;
      await validateEngineLink(bridge, await readBytes(cpu), functions, manifest.backend.reuse);
    } else {
      await compileBackend(bridge, manifest.backend.reuse);
    }
  } else {
    await validateEntrypoint(manifest, () => readText(manifest.entrypoint));
  }
}
