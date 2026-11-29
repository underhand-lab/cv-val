import { Capacitor } from '@capacitor/core';
import type { CatalogDownload, ModelListing, ModelManifest } from '@shared/models/contract';
import { httpsUrl, readCatalog } from '@shared/models/validation';
import { listDefaultModels, listDefaultCatalog, mergeModelCatalog } from '../catalog';
import { checkedBytes, fetchBytes } from './bytes';
import type { PackageSource } from './zip';

export const starterId = 'mediapipe-pose-lite';
const models = listDefaultModels();
export function bundledSource(id: string, version?: string, signal?: AbortSignal): { manifest: ModelManifest; source: PackageSource } | undefined {
    const model = models.find(model => model.id === id);
    if (!model?.manifest || !model.directory || (version && model.manifest.version !== version)) return;
    return {
        manifest: model.manifest,
        async source(file, write) {
            const relative = `${model.directory}/${file.path.slice('assets/'.length)}`;
            const mobileRoot = import.meta.env.VITE_WEB_MODEL_BASE_URL?.trim() ||
                'https://raw.githubusercontent.com/underhand-lab/cv-val/c97fc45702f33ad93612dfa99d2fb2c650d8cea9/public/external/models';
            const path = Capacitor.isNativePlatform() && model.id !== starterId
                ? new URL(relative, httpsUrl(`${mobileRoot.replace(/\/+$/, '')}/`))
                : new URL(model.resolveAsset(file.path), document.baseURI);
            await write(await fetchBytes(path, file.size, 300_000, signal));
        },
    };
}

export async function remoteCatalog(signal?: AbortSignal): Promise<CatalogDownload[]> {
    const configured = import.meta.env.VITE_MODEL_CATALOG_URL?.trim();
    if (!configured) return [];
    const url = httpsUrl(configured);
    const source = await fetchBytes(url, 1024 * 1024, 30_000, signal);
    const text = await new Response(await checkedBytes(source, 1024 * 1024)).text();
    return readCatalog(text, url);
}

export async function portableCatalog(): Promise<ModelListing[]> {
    const downloads = await remoteCatalog().catch(error => {
        console.warn('Model catalog could not be loaded', error);
        return [];
    });
    return mergeModelCatalog(listDefaultCatalog(), downloads);
}
