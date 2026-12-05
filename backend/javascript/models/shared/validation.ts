import Ajv from 'ajv';
import schema from '../../../../docs/model-packages/manifest.schema.json';
import { MODEL_ADAPTER_TYPES, type ModelManifest, type CatalogDownload } from './contract';

export const PACKAGE_LIMIT = 512 * 1024 * 1024;
export const MANIFEST_LIMIT = 256 * 1024;
export const GRAPH_LIMIT = 16 * 1024 * 1024;
export const ENTRY_LIMIT = 1024;
const assetPath = /^assets\/(?:[a-z0-9][a-z0-9._-]*\/)*[a-z0-9][a-z0-9._-]*$/;
const schemaValid = new Ajv({ ownProperties: true }).compile(schema);

export function validPath(name: string): boolean {
    return name === 'manifest.json' || (name.length <= 240 && !/[\r\n]/.test(name) && assetPath.test(name) &&
        name.split('/').every(part => !part.endsWith('.') &&
            !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/.test(part)));
}

export function readManifest(json: string): ModelManifest {
    const data: unknown = JSON.parse(json);
    if (!schemaValid(data)) throw new Error(`Invalid model manifest: ${schemaValid.errors?.[0]?.message}`);
    const manifest = data as ModelManifest;
    const { id } = manifest.adapter;
    const adapterType = Object.hasOwn(MODEL_ADAPTER_TYPES, id)
        ? MODEL_ADAPTER_TYPES[id as keyof typeof MODEL_ADAPTER_TYPES] : undefined;
    const files = new Set(manifest.files.map(file => file.path));
    if (adapterType !== manifest.resultType || !validPath(`assets/${manifest.id}`) ||
        files.size !== manifest.files.length || !files.has(manifest.entrypoint) ||
        !manifest.files.every(file => validPath(file.path))) {
        throw new Error('Unsupported adapter or model file declaration');
    }
    return manifest;
}

export async function validateEntrypoint(manifest: ModelManifest, loadText: () => Promise<string>): Promise<void> {
    const { entrypoint, files, resultType, adapter } = manifest;
    if (adapter.id === 'onnx-yolo11-ball') {
        if (!entrypoint.endsWith('.onnx') || files.length !== 1) throw new Error('Invalid ONNX model files');
        return;
    }
    if (resultType === 'pose') {
        if (!entrypoint.endsWith('.task') || files.length !== 1) throw new Error('Invalid MediaPipe model files');
        return;
    }
    if (!entrypoint.endsWith('.json') || files.find(file => file.path === entrypoint)!.size > GRAPH_LIMIT) {
        throw new Error('Invalid TF.js model entrypoint');
    }
    const graph = JSON.parse(await loadText());
    if (graph?.format !== 'graph-model' || !Array.isArray(graph.weightsManifest) || !graph.weightsManifest.length) {
        throw new Error('Invalid TF.js GraphModel');
    }
    const expected = new Set([entrypoint]);
    const directory = entrypoint.slice(0, entrypoint.lastIndexOf('/') + 1);
    for (const group of graph.weightsManifest) {
        if (!Array.isArray(group?.paths) || !group.paths.length) throw new Error('Invalid TF.js weight references');
        for (const name of group.paths) {
            const path = typeof name === 'string' ? directory + name : '';
            if (!validPath(path) || !path.endsWith('.bin')) throw new Error('Invalid TF.js weight path');
            expected.add(path);
        }
    }
    if (expected.size !== files.length || !files.every(file => expected.has(file.path))) {
        throw new Error('TF.js model weight references do not match the package files');
    }
}

export function httpsUrl(value: string): URL {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Model catalog requires HTTPS URLs');
    return url;
}

export function readCatalog(json: string, catalogUrl: URL): CatalogDownload[] {
    const value: unknown = JSON.parse(json);
    if (!Array.isArray(value)) throw new Error('Invalid model catalog');
    const keys = new Set<string>();
    return value.filter(item => item?.schemaVersion === 3).map((item: CatalogDownload) => {
        if (!item || typeof item.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.id) ||
            item.id.length > 64 || !validPath(`assets/${item.id}`) || typeof item.version !== 'string' ||
            !/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(item.version) ||
            typeof item.label !== 'string' || !item.label.trim() || item.label.length > 120 ||
            typeof item.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(item.sha256) ||
            !Number.isSafeInteger(item.size) || item.size <= 0 || item.size > PACKAGE_LIMIT ||
            typeof item.url !== 'string') throw new Error('Invalid model catalog entry');
        const key = `${item.id}@${item.version}`;
        if (keys.has(key)) throw new Error('Duplicate model catalog entry');
        keys.add(key);
        return {
            schemaVersion: 3, id: item.id, version: item.version, label: item.label, sha256: item.sha256, size: item.size,
            url: httpsUrl(new URL(item.url, catalogUrl).href).href,
        };
    });
}
