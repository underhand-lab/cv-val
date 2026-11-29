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
    return defaultModels.map(model => ({
        id: model.id,
        version: model.manifest?.version ?? '1.0.0',
        label: model.label,
        size: model.manifest?.files.reduce((sum, file) => sum + file.size, 0) ?? 0,
        available: Boolean(model.manifest),
        bundled,
    }));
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
