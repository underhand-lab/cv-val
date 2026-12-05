import { createSHA256 } from 'hash-wasm';
import { PACKAGE_LIMIT } from '../../../../../backend/javascript/models/shared/validation';

export async function checkedBytes(
    source: ReadableStream<Uint8Array<ArrayBuffer>>,
    max: number,
    expected?: { size: number; sha256: string },
    signal?: AbortSignal,
    onBytes?: (count: number) => void,
): Promise<ReadableStream<Uint8Array<ArrayBuffer>>> {
    const hash = expected ? await createSHA256() : undefined;
    let size = 0;
    return source.pipeThrough(new TransformStream({
        transform(chunk, controller) {
            if (signal?.aborted) throw new Error('Model transfer cancelled');
            size += chunk.length;
            if (size > max) throw new Error('Model file exceeds its declared size limit');
            hash?.update(chunk);
            onBytes?.(chunk.length);
            controller.enqueue(chunk);
        },
        flush() {
            if (expected && (size !== expected.size || hash?.digest() !== expected.sha256)) {
                throw new Error('Model file size or SHA-256 does not match');
            }
        },
    }), { signal });
}

export async function fetchBytes(url: URL, max = PACKAGE_LIMIT, timeout = 300_000, signal?: AbortSignal) {
    const timeoutSignal = AbortSignal.timeout?.(timeout);
    const response = await fetch(url, {
        signal: signal && timeoutSignal && AbortSignal.any ? AbortSignal.any([signal, timeoutSignal]) : signal ?? timeoutSignal,
        redirect: 'error',
    });
    if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new Error(`Model server returned HTTP ${response.status}`);
    }
    if (Number(response.headers.get('Content-Length')) > max) {
        await response.body.cancel();
        throw new Error('Model file exceeds its declared size limit');
    }
    return response.body;
}

export async function bytesToBlob(bytes: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<Blob> {
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    await bytes.pipeTo(new WritableStream({ write(chunk) { chunks.push(chunk); } }));
    return new Blob(chunks);
}
