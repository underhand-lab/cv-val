import type { DesktopModels, ModelStorage, ModelTransfer } from '@shared/models/contract';
import { checkTransfer } from '@shared/models/transfer';
import { createModelDetector } from './adapter';
import { createAnalysisDetector, getBundledWasm, listDefaultCatalog, mergeModelCatalog } from './catalog';

export function getDesktopModels(): DesktopModels | undefined {
    return (window as Window & { api?: { models?: DesktopModels } }).api?.models;
}

const portable = () => import('./storage/portable').then(module => module.portableModels);
async function invalidateAfter<T>(action: Promise<T>): Promise<T> {
    const result = await action;
    const { invalidateBrowserWasmModels } = await import('./wasm-detector');
    await invalidateBrowserWasmModels().catch(console.error);
    return result;
}

const portableStorage: ModelStorage = {
    nativePicker: false,
    list: async () => (await portable()).list(),
    importPackage: async (kind, source, transfer) => invalidateAfter((await portable()).importPackage(kind, source, transfer)),
    catalog: async () => (await portable()).catalog(),
    download: async (id, version, transfer) => invalidateAfter((await portable()).download(id, version, transfer)),
    remove: async id => invalidateAfter((await portable()).remove(id)),
    acquire: async (id, transfer) => (await portable()).acquire(id, transfer),
};

async function desktopTransfer<T>(
    desktop: DesktopModels, run: (requestId?: string) => Promise<T>, transfer?: ModelTransfer,
): Promise<T> {
    if (!transfer) return run();
    checkTransfer(transfer);
    const id = crypto.randomUUID();
    const detach = desktop.onProgress(id, progress => transfer.onProgress?.(progress));
    const abort = () => desktop.cancelTransfer(id);
    transfer.signal?.addEventListener('abort', abort, { once: true });
    try {
        return await run(id);
    } finally {
        detach();
        transfer.signal?.removeEventListener('abort', abort);
    }
}

let desktopStorage: ModelStorage | undefined;
export function getModelStorage(): ModelStorage {
    const desktop = getDesktopModels();
    if (!desktop) return portableStorage;
    return desktopStorage ??= {
        ...desktop,
        nativePicker: true,
        async catalog() {
            return mergeModelCatalog(listDefaultCatalog(true), await desktop.catalog());
        },
        importPackage: (kind, _source, transfer) => desktopTransfer(desktop, id => desktop.importPackage(kind, id), transfer),
        download: (id, version, transfer) => desktopTransfer(desktop, requestId => desktop.download(id, version, requestId), transfer),
        async acquire(id) {
            const lease = await desktop.acquire(id);
            if (!lease) return null;
            return {
                model: lease.model,
                asset: path => new URL(path, lease.baseUrl).href,
                release: () => desktop.release(lease.token),
            };
        },
    };
}

export async function openAnalysisDetector(type: string, modelId: string, transfer?: ModelTransfer) {
    const lease = await getModelStorage().acquire(modelId, transfer);
    if (!lease) {
        checkTransfer(transfer);
        const bundled = type === 'pose' || type === 'ball' || type === 'bat' ? getBundledWasm(modelId, type) : undefined;
        if (bundled) {
            const { createWasmDetector } = await import('./wasm-detector');
            return { detector: createWasmDetector(bundled.manifest, bundled.asset, true), release: async () => {} };
        }
        return { detector: createAnalysisDetector(type, modelId), release: async () => {} };
    }

    try {
        checkTransfer(transfer);
        const { model, asset, release } = lease;
        if (model.pipeline) throw new Error('Select pipeline analysis for this model');
        if (type !== model.resultType) throw new Error('This model is unavailable for the selected analysis type');
        if (model.wasm) {
            const { createWasmDetector } = await import('./wasm-detector');
            return { detector: createWasmDetector(model.wasm, asset), release };
        }
        const directory = model.entrypoint.slice(0, model.entrypoint.lastIndexOf('/') + 1);
        const detector = createModelDetector(model, asset, async name => asset(directory + name));
        return { detector, release };
    } catch (error) {
        await lease.release();
        throw error;
    }
}
