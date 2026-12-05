import type { PackageManifest } from '../../../../../backend/javascript/models/shared/contract';
import { databaseRequest, listStoredModels } from './database';
import { assetStorage } from './assets';
import { holdGeneration, ifGenerationUnused } from './lease-lock';

export function engineAssetKeys(manifest: PackageManifest) {
    const keys = new Map<string, string>();
    if (manifest.schemaVersion !== 2 || !manifest.engine) return keys;
    const { cpu, gpu } = manifest.engine;
    for (const file of manifest.files) {
        if (file.path === cpu || file.path === gpu?.path) keys.set(file.path, `engine-${file.sha256}/module.wasm`);
    }
    return keys;
}

export async function storeEngine(key: string, blob: Blob) {
    await databaseRequest('files', 'readwrite', store => {
        const lookup = store.getKey(key);
        lookup.onsuccess = () => {
            if (lookup.result === undefined) store.add(blob, key);
        };
        return lookup;
    });
}

const leases = new Map<string, number>();

export async function holdEngine(key: string) {
    const unlock = await holdGeneration(key);
    leases.set(key, (leases.get(key) ?? 0) + 1);
    return async () => {
        const count = (leases.get(key) ?? 1) - 1;
        if (count) leases.set(key, count);
        else leases.delete(key);
        await unlock();
    };
}

export async function collectEngines(keys: Iterable<string>) {
    const pending = new Set(keys);
    if (!pending.size) return;
    const active = new Set((await listStoredModels()).flatMap(entry => [...engineAssetKeys(entry.manifest).values()]));
    for (const key of pending) {
        if (active.has(key) || leases.has(key)) continue;
        await ifGenerationUnused(key, async () => {
            await databaseRequest('files', 'readwrite', store => store.delete(key));
        });
    }
}

export const readEngine = (key: string) => assetStorage.idb.read(key);
export const engineUrl = (key: string) => assetStorage.idb.url(key);
