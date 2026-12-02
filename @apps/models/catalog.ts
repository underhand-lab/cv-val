import { bundledWasmAsset, BUNDLED_ENGINE_INDEX, readBundledEngineIndex, readBundledWasmManifest } from '@shared/models/wasm/bundled';
import { modelAssetUrl } from '@apps/common/modelAssetUrl';
import manifests from './default-manifests.json';
import { createModelDetector, type ModelDetector } from './adapter';
import type { InstalledModel, ModelAdapterRef, ModelListing, ModelManifest, ModelResultType } from '@shared/models/contract';

interface CatalogAsset {
    id: string;
    label: string;
    resultType: ModelResultType;
    entrypoint: string;
    resolveAsset: (entrypoint: string) => string;
    directory?: string;
    manifest?: ModelManifest;
}

const v2Manifests = import.meta.glob<string>([
    '/public/external/models/v2/*/manifest.json', '/public/external/models/v2/shared-engines.json',
], {
    eager: true, query: '?raw', import: 'default',
});
const bundledEngines = readBundledEngineIndex(v2Manifests[`/public/external/models/${BUNDLED_ENGINE_INDEX}`]);

export function getBundledWasm(id: string, type?: ModelResultType) {
    if (import.meta.env.MODE === 'mobile' && id !== 'mediapipe-pose-lite') return undefined;
    const model = defaultModels.find(entry => entry.id === id && (type === undefined || entry.resultType === type) && entry.adapter);
    if (!model) return undefined;
    const directory = `v2/${id}`;
    const source = v2Manifests[`/public/external/models/${directory}/manifest.json`];
    if (source === undefined) return undefined;
    const manifest = readBundledWasmManifest(source, id, model.resultType);
    return {
        manifest,
        asset: (asset: string) => modelAssetUrl(bundledWasmAsset(manifest, asset, bundledEngines)),
    };
}

type CatalogModel = CatalogAsset & { adapter: ModelAdapterRef | null };

function bundledModel(
    id: string,
    label: string,
    resultType: ModelResultType,
    entrypoint: string,
    adapterId: string | null,
): CatalogModel {
    return {
        id, label, resultType, entrypoint,
        adapter: adapterId === null ? null : { id: adapterId, apiVersion: 1 },
        resolveAsset: modelAssetUrl,
    };
}

function bundledPackage(id: string, resultType: ModelResultType, directory: string): CatalogModel {
    const data = manifests.find(entry => entry.id === id);
    if (!data || data.schemaVersion !== 1 || data.resultType !== resultType) {
        throw new Error(`Unexpected manifest for model ${id}`);
    }
    const manifest: ModelManifest = { ...data, schemaVersion: 1, resultType };
    return {
        ...manifest, manifest, directory,
        resolveAsset: path => modelAssetUrl(`${directory}/${path.slice('assets/'.length)}`),
    };
}

const yoloSizes = ['x', 'l', 'm', 'n', 's'] as const;
const defaultModels: readonly CatalogModel[] = [
    ...(['heavy', 'full', 'lite'] as const).map(size => bundledPackage(`mediapipe-pose-${size}`, 'pose', 'mediapipe')),
    ...yoloSizes.map(size => bundledPackage(
        `yolo11${size}-ball`, 'ball', `yolo11/yolo11${size}_web_model`,
    )),
    ...yoloSizes.map(size => bundledPackage(
        `yolo11${size}-bat`, 'bat', `yolo11/yolo11${size}-seg_web_model`,
    )),
    bundledModel('yolo26n', 'YOLO26n', 'ball', 'yolo26/yolo26n_web_model/model.json', null),
    bundledModel('efficientdet-lite0', 'EfficientDet Lite0', 'ball', 'mediapipe/efficientdet_lite0.tflite', null),
];

export function listDefaultModels(): readonly CatalogModel[] {
    return defaultModels;
}

export function listDefaultCatalog(bundled = false): ModelListing[] {
    return defaultModels.map(model => {
        const wasm = getBundledWasm(model.id, model.resultType);
        const manifest = wasm?.manifest ?? model.manifest;
        return {
            id: model.id,
            version: manifest?.version ?? '1.0.0',
            label: model.label,
            size: manifest?.files.reduce((sum, file) => sum + file.size, 0) ?? 0,
            available: Boolean(manifest),
            bundled: bundled || Boolean(wasm),
        };
    });
}

export function mergeModelCatalog(defaults: ModelListing[], remote: ModelListing[]): ModelListing[] {
    const keys = new Set(defaults.map(model => `${model.id}@${model.version}`));
    return [...defaults, ...remote.filter(model => !keys.has(`${model.id}@${model.version}`))];
}

export function listAnalysisModels(installed: readonly InstalledModel[] = []): Record<string, Record<string, string>> {
    const groups: Record<string, Record<string, string>> = {};
    const merged = new Map(listDefaultModels().map(model => [model.id, model as CatalogModel | InstalledModel]));
    for (const model of installed) merged.set(model.id, model);
    for (const model of merged.values()) {
        if ('pipeline' in model && model.pipeline) {
            const labels = Object.values(model.targets).map(target => target.label).join(', ');
            (groups.pipeline ??= {})[model.id] = `${model.label} · ${labels}`;
            continue;
        }
        if (!model.adapter) continue;
        (groups[model.resultType] ??= {})[model.id] = model.label;
    }
    return groups;
}

export function createAnalysisDetector(type: string, modelId: string): ModelDetector {
    const model = listDefaultModels().find(entry => entry.resultType === type && entry.id === modelId);
    if (!model?.adapter) {
        throw new Error(`Unavailable analysis model: ${type}/${modelId}`);
    }
    return createModelDetector({ ...model, adapter: model.adapter }, model.resolveAsset);
}
