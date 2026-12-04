import { readPipelineManifest, type PipelineManifest } from '../../../../backend/javascript/models/pipeline/manifest';
import { readWasmStagePackage } from '../../../../backend/javascript/models/pipeline/wasm-backend';
import { readTargetSchemas } from '../../../../backend/javascript/models/pipeline/result';
import type { PackageManifest } from './contract';
import { compileBackend, validateEngineLink } from './wasm/module';
import type { WasmManifest } from './wasm/package';

export function readPackageManifest(json: string): PipelineManifest {
  const data = JSON.parse(json);
  if (data?.schemaVersion !== 3) throw new Error('Only v3 model packages are supported');
  return readPipelineManifest(json);
}

export async function validatePackageEntrypoint(
  manifest: PipelineManifest | WasmManifest,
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
    return;
  }
  await readTargetSchemas(manifest, readText);
  for (const path of new Set(manifest.stages.flatMap(stage => stage.type === 'wasm' ? [stage.module] : []))) {
    if (!WebAssembly.validate(await readBytes(path))) throw new Error(`Invalid pipeline Wasm module: ${path}`);
  }
  for (const stage of manifest.stages) {
    if (stage.type !== 'wasm-backend') continue;
    const { manifest: nested, root } = await readWasmStagePackage(stage.package, manifest.files, readText);
    await validatePackageEntrypoint(nested, path => readText(root + path), path => readBytes(root + path));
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
