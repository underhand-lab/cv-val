import { MANIFEST_LIMIT } from '../../../../frontend/shared/shared/models/validation';
import { createInstance, type GpuHostFactory } from '../../../../frontend/shared/shared/models/wasm/instance';
import { loadInstalledWasm } from '../../../../frontend/shared/shared/models/wasm/load-installed';
import { readWasmManifest } from '../../../../frontend/shared/shared/models/wasm/package';
import type { PipelineManifest } from './manifest';
import type { PipelineFrame } from './runner';

export async function readWasmStagePackage(
    path: string, files: PipelineManifest['files'], readText: (path: string) => Promise<string>,
) {
    const root = path.slice(0, path.lastIndexOf('/') + 1);
    const metadata = files.find(file => file.path === path);
    if (!metadata || metadata.size > MANIFEST_LIMIT) throw new Error('Invalid pose stage manifest size');
    const manifest = readWasmManifest(JSON.parse(await readText(path)));
    for (const expected of manifest.files) {
        const file = files.find(file => file.path === root + expected.path);
        if (file?.sha256 !== expected.sha256 || file.size !== expected.size) {
            throw new Error(`Invalid pose stage asset: ${expected.path}`);
        }
    }
    return { manifest, root };
}

export async function openWasmBackend(
    path: string, files: PipelineManifest['files'], load: (path: string) => Promise<Uint8Array<ArrayBuffer>>,
    gpuHost?: GpuHostFactory,
) {
    const { manifest, root } = await readWasmStagePackage(path, files, async name => new TextDecoder().decode(await load(name)));
    const model = await loadInstalledWasm(manifest, name => load(root + name));
    const session = await createInstance(model, gpuHost, true);
    let timestampMs = -1;
    return (frame: PipelineFrame) => {
        timestampMs = Math.max(timestampMs + 1, Math.round(frame.timestampUs / 1000));
        return session.process({ ...frame, timestampMs });
    };
}
