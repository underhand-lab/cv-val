import { readPipelineManifest, type PipelineManifest } from './pipeline/manifest';
import { readTargetSchemas } from './pipeline/result';
import type { PackageManifest } from './contract';
import { readManifest, validateEntrypoint } from './validation';
import { compileBackend, validateEngineLink } from './wasm/module';
import { readWasmManifest } from './wasm/package';

export function readPackageManifest(json: string): PackageManifest {
  const data = JSON.parse(json);
  if (data?.schemaVersion === 3) return readPipelineManifest(json);
  return data?.schemaVersion === 2 ? readWasmManifest(data) : readManifest(json);
}

export async function validatePackageEntrypoint(
  manifest: PackageManifest,
  readText: (path: string) => Promise<string>,
  readBytes: (path: string) => Promise<Uint8Array<ArrayBuffer>>,
) {
  if (manifest.schemaVersion === 3) {
    await readTargetSchemas(manifest, readText);
    for (const path of new Set(manifest.stages.flatMap(stage => stage.type === 'wasm' ? [stage.module] : []))) {
      if (!WebAssembly.validate(await readBytes(path))) throw new Error(`Invalid pipeline Wasm module: ${path}`);
    }
  } else if (manifest.schemaVersion === 2) {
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

export async function validateInstalledTargetSchemas(
  manifest: PipelineManifest,
  readText: (path: string) => Promise<string>,
  installed: Iterable<{ manifest: PackageManifest; readText(path: string): Promise<string> }>,
) {
  const hashes = new Map<string, string>();
  for (const model of installed) {
    if (model.manifest.schemaVersion !== 3) continue;
    for (const { id, sha256 } of (await readTargetSchemas(model.manifest, model.readText, hashes)).values()) {
      hashes.set(id, sha256);
    }
  }
  await readTargetSchemas(manifest, readText, hashes);
}
