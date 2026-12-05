import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { CatalogDownload, ModelTransfer } from '../../../../backend/javascript/models/shared/contract';
import { httpsUrl, readCatalog } from '../../../../backend/javascript/models/shared/validation';
import type { ModelStore } from './store';
import { reportBytes, transferError } from '../../../../backend/javascript/models/shared/transfer';
import { copyVerified } from './validate';

async function fetchModel(url: URL, timeout: number, signal?: AbortSignal): Promise<Response> {
    const response = await fetch(url, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout), redirect: 'error' });
    if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new Error(`Model server returned HTTP ${response.status}`);
    }
    return response;
}

export async function modelCatalog(source?: string, signal?: AbortSignal): Promise<CatalogDownload[]> {
    if (!source) return [];
    const url = httpsUrl(source);
    const response = await fetchModel(url, 30_000, signal);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of Readable.fromWeb(response.body as import('node:stream/web').ReadableStream)) {
        size += chunk.length;
        if (size > 1024 * 1024) throw new Error('Model catalog exceeds the size limit');
        chunks.push(chunk);
    }
    return readCatalog(Buffer.concat(chunks).toString('utf8'), url);
}

export async function downloadModel(store: Pick<ModelStore, 'install'>, model: CatalogDownload, transfer?: ModelTransfer) {
    const directory = await mkdtemp(join(tmpdir(), 'cvval-model-'));
    try {
        const zip = join(directory, 'package.zip');
        const response = await fetchModel(httpsUrl(model.url), 300_000, transfer?.signal);
        await copyVerified(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), zip,
            model.size, model.sha256, model.size, transfer?.signal, reportBytes(transfer, 'downloading', model.size));
        return await store.install(zip, 'zip', model, transfer);
    } catch (error) {
        return transferError(error, transfer);
    } finally {
        await rm(directory, { recursive: true, force: true }).catch(console.error);
    }
}
