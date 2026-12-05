import type { CatalogDownload, ModelListing, PackageManifest } from '../../../../../backend/javascript/models/shared/contract';
import { httpsUrl, readCatalog } from '../../../../../backend/javascript/models/shared/validation';
import { mergeModelCatalog } from '../catalog';
import { checkedBytes, fetchBytes } from './bytes';
import { getBundledPipeline, listBundledPipelines } from '../bundled-pipelines';
import type { PackageSource } from './zip';

export function bundledSource(id: string, version: string, signal?: AbortSignal): { manifest: PackageManifest; source: PackageSource } | undefined {
    const pipeline = getBundledPipeline(id, version);
    if (!pipeline) return;
    return {
        manifest: pipeline.manifest,
        async source(file, write) {
            const url = new URL(pipeline.asset(file.path), document.baseURI);
            await write(await fetchBytes(url, file.size, 300_000, signal));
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
    return mergeModelCatalog(listBundledPipelines(), downloads);
}
