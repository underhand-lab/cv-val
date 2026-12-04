import type { FrameStorageRequest } from './opfs-frame-worker';

export function createOpfsFrameStore() {
    const worker = new Worker(new URL('./opfs-frame-worker.ts', import.meta.url), { type: 'module' });
    const requests = new Map<number, ReturnType<typeof Promise.withResolvers<unknown>>>();
    let nextId = 0;
    let failure: Error | undefined;
    let closing = false;

    worker.onmessage = ({ data }) => {
        const request = requests.get(data.id);
        requests.delete(data.id);
        if (data.error) request?.reject(new Error(data.error));
        else request?.resolve(data.value);
    };
    function terminate(error: Error) {
        failure = error;
        worker.terminate();
        for (const request of requests.values()) request.reject(error);
        requests.clear();
    }
    worker.onerror = event => terminate(new Error(event.message || 'OPFS frame worker failed'));
    function send<T>(request: FrameStorageRequest): Promise<T> {
        if (failure) return Promise.reject(failure);
        const id = ++nextId;
        const response = Promise.withResolvers<unknown>();
        requests.set(id, response);
        worker.postMessage({ id, request }, request.op === 'write' ? [request.pixels.buffer] : []);
        return response.promise as Promise<T>;
    }
    return {
        open: (file: Blob, width: number, height: number) => send<{ disabled?: boolean; count?: number; duration?: number; fps?: number }>({ op: 'open', file, width, height }),
        write: (slot: number, timestampMs: number, pixels: Uint8Array<ArrayBuffer>) => send<void>({ op: 'write', slot, timestampMs, pixels }),
        read: (slot: number) => send<{ rgb: Uint8Array<ArrayBuffer>; timestampMs: number }>({ op: 'read', slot }),
        finish: (slots: number[], metadata: Extract<FrameStorageRequest, { op: 'finish' }>['metadata']) =>
            send<void>({ op: 'finish', slots, metadata }),
        close() {
            if (closing) return;
            closing = true;
            const timer = setTimeout(() => terminate(new Error('OPFS frame store closed')), 2000);
            void send<void>({ op: 'close' }).catch(() => {}).finally(() => {
                clearTimeout(timer);
                terminate(new Error('OPFS frame store closed'));
            });
        },
    };
}
