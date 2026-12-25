import type { PipelineManifest } from '../pipeline/manifest';
import type { WasmManifest } from './wasm/package';

export type ModelResultType = 'pose' | 'ball' | 'bat';

export const MODEL_ADAPTER_TYPES = {
    'mediapipe-pose': 'pose',
    'tfjs-yolo-ball': 'ball',
    'onnx-yolo11-ball': 'ball',
    'tfjs-yolo-bat': 'bat',
} satisfies Record<string, ModelResultType>;

export interface ModelAdapterRef {
    id: string;
    apiVersion: number;
}

export interface ModelManifest {
    schemaVersion: 1;
    id: string;
    version: string;
    label: string;
    resultType: ModelResultType;
    adapter: ModelAdapterRef;
    entrypoint: string;
    files: { path: string; size: number; sha256: string }[];
}

export type PackageManifest = ModelManifest | WasmManifest | PipelineManifest;
type LegacyInstalledModel = Omit<ModelManifest, 'files' | 'schemaVersion'> & {
    size: number;
    wasm?: WasmManifest;
    pipeline?: undefined;
};
type PipelineInstalledModel = Pick<PipelineManifest, 'id' | 'version' | 'label'> & {
    size: number;
    pipeline: PipelineManifest;
    targets: PipelineManifest['targets'];
    executionAvailable: true;
    wasm?: undefined;
};
export type InstalledModel = LegacyInstalledModel | PipelineInstalledModel;

export interface ModelProgress {
    phase: 'preparing' | 'downloading' | 'installing' | 'committing';
    received: number;
    total?: number;
}

export interface ModelTransfer {
    signal?: AbortSignal;
    onProgress?(progress: ModelProgress): void;
}
export interface ModelListing {
    id: string;
    version: string;
    label: string;
    size: number;
    resultLabels?: string[];
    available?: boolean;
    bundled?: boolean;
}

export interface CatalogDownload extends ModelListing {
    schemaVersion: 3;
    sha256: string;
    url: string;
}

export interface ModelLease {
    model: InstalledModel;
    asset(path: string): string;
    release(): Promise<void>;
}

export interface ModelStorage {
    nativePicker: boolean;
    list(): Promise<InstalledModel[]>;
    importPackage(kind: 'folder' | 'zip', source?: Blob, transfer?: ModelTransfer): Promise<InstalledModel | null>;
    catalog(): Promise<ModelListing[]>;
    download(id: string, version: string, transfer?: ModelTransfer): Promise<InstalledModel>;
    remove(id: string): Promise<void>;
    acquire(id: string, transfer?: ModelTransfer): Promise<ModelLease | null>;
}

export interface DesktopModels {
    list(): Promise<InstalledModel[]>;
    importPackage(kind: 'folder' | 'zip', requestId?: string): Promise<InstalledModel | null>;
    catalog(): Promise<CatalogDownload[]>;
    download(id: string, version: string, requestId?: string): Promise<InstalledModel>;
    remove(id: string): Promise<void>;
    acquire(id: string): Promise<{ model: InstalledModel; token: string; baseUrl: string } | null>;
    onProgress(requestId: string, listener: (progress: ModelProgress) => void): () => void;
    cancelTransfer(requestId: string): void;
    release(token: string): Promise<void>;
}

export interface InstalledPlugin { id: string; name: string; version: string; label: string; path?: string }

export interface PluginResultsUpdate {
    analysisTools: Record<string, Record<string, unknown>>;
    pluginErrors?: { id: string; error: string }[];
    analysisVersion?: number;
    sessionId?: string | null;
}

export interface DesktopPlugins {
    /** `requested`를 지정하면 그 플러그인만 실행한다. `disabled`와 함께 쓸 수 없다. */
    runMissing?(result: string, fps: number, disabled: string[], requested?: readonly string[]): Promise<PluginResultsUpdate>;
    list(): Promise<InstalledPlugin[]>;
    importPackage(sessionId?: string): Promise<{ plugin: InstalledPlugin } & PluginResultsUpdate | null>;
    remove(id: string, sessionId?: string): Promise<PluginResultsUpdate>;
}

export function describeModel(manifest: PackageManifest): InstalledModel {
    const { id, version, label, files } = manifest;
    const size = files.reduce((sum, file) => sum + file.size, 0);
    if (manifest.schemaVersion === 3) {
        return { id, version, label, size, pipeline: manifest, targets: manifest.targets, executionAvailable: true };
    }
    const { resultType } = manifest;
    if (manifest.schemaVersion === 2) {
        return { id, version, label, resultType, size, adapter: { id: 'wasm', apiVersion: 1 },
            entrypoint: manifest.backend.path, wasm: manifest };
    }
    return { id, version, label, resultType, adapter: manifest.adapter, entrypoint: manifest.entrypoint, size };
}
