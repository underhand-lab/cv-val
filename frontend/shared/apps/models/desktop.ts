import type { DesktopModels, ModelStorage, ModelTransfer } from '../../../../backend/javascript/models/shared/contract';
import { checkTransfer } from '../../../../backend/javascript/models/shared/transfer';
import { mergeModelCatalog } from './catalog';
import { listBundledPipelines } from './bundled-pipelines';

export function getDesktopModels(): DesktopModels | undefined {
    return (window as Window & { api?: { models?: DesktopModels } }).api?.models;
}

const portable = () => import('./storage/portable').then(module => module.portableModels);
const portableStorage: ModelStorage = {
    nativePicker: false,
    list: async () => (await portable()).list(),
    importPackage: async (kind, source, transfer) => (await portable()).importPackage(kind, source, transfer),
    catalog: async () => (await portable()).catalog(),
    download: async (id, version, transfer) => (await portable()).download(id, version, transfer),
    remove: async id => (await portable()).remove(id),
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
            return mergeModelCatalog(listBundledPipelines(), await desktop.catalog());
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
