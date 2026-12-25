import type { VideoCore, VideoSessionInfo } from '@shared/video-core';
import type { VideoFrameLease } from '@backend/cv-val/core/data/cvval-data';

export function getDesktopVideo() {
    const api = (window as Window & { api?: Partial<VideoCore> }).api;
    return api?.video && api.analysis ? api as VideoCore : undefined;
}

/** Room for the frames playback loads ahead and the ones on screen. */
const maxEntries = 8;

export function createDesktopFrameReader(api: VideoCore['video'], session: VideoSessionInfo) {
    const { width, height, frameCount, id, frameToken } = session;
    const images: ImageBitmap[] = new Array(frameCount);
    interface Entry { refs: number; request: AbortController; loaded: Promise<ImageBitmap>; bitmap?: ImageBitmap }
    const entries = new Map<number, Entry>();
    let requests = 0;
    const controller = new AbortController();
    let changed = Promise.withResolvers<void>();
    function notify() {
        changed.resolve();
        changed = Promise.withResolvers<void>();
    }

    async function load(index: number, request: AbortController) {
        let frame: Uint8Array | ImageBitmap;
        if (frameToken) {
            const name = String(++requests);
            request.signal.addEventListener('abort', () => api.cancelFrame?.(id, name), { once: true });
            const response = await fetch(`cvval-frame://cache/${frameToken}/${index}?request=${name}`, {
                signal: AbortSignal.any([controller.signal, request.signal]),
            });
            if (!response.ok) throw new Error('Video frame is unavailable');
            frame = new Uint8Array(await response.arrayBuffer());
        } else {
            frame = await api.frame!(id, index);
        }
        if (frame instanceof ImageBitmap) return frame;
        if (frame.length !== width * height * 3) throw new Error('Invalid RGB frame length');
        const image = new ImageData(width, height);
        // Writing whole little-endian RGBA pixels is faster than writing each channel.
        const pixels = new Uint32Array(image.data.buffer);
        for (let from = 0, to = 0; to < pixels.length; from += 3, to++) {
            pixels[to] = 0xff000000 | frame[from + 2] << 16 | frame[from + 1] << 8 | frame[from];
        }
        return createImageBitmap(image);
    }

    async function read(index: number, signal?: AbortSignal): Promise<VideoFrameLease> {
        if (!Number.isSafeInteger(index) || index < 0 || index >= images.length) throw new Error('Video frame is unavailable');
        while (!entries.has(index) && entries.size >= maxEntries) {
            controller.signal.throwIfAborted();
            const evict = [...entries].find(([, entry]) => entry.refs === 0);
            if (evict) {
                evict[1].bitmap?.close();
                entries.delete(evict[0]);
                delete images[evict[0]];
            } else await changed.promise;
        }
        controller.signal.throwIfAborted();
        signal?.throwIfAborted();
        let entry = entries.get(index);
        if (!entry) {
            const request = new AbortController();
            const created: Entry = { refs: 0, request, loaded: load(index, request) };
            created.loaded = created.loaded.then(bitmap => {
                if (controller.signal.aborted || request.signal.aborted) {
                    if (!created.refs) bitmap.close();
                } else images[index] = bitmap;
                created.bitmap = bitmap;
                return bitmap;
            }).catch(error => {
                if (entries.get(index) === created) entries.delete(index);
                notify();
                throw error;
            });
            entry = created;
        }
        entries.delete(index);
        entries.set(index, entry);
        entry.refs++;
        const active = entry;
        let released = false;
        function release() {
            if (released) return;
            released = true;
            if (--active.refs === 0 && controller.signal.aborted) active.bitmap?.close();
            notify();
        }
        function cancel() {
            if (frameToken && active.refs === 1 && !active.bitmap && !released) {
                entries.delete(index);
                active.request.abort();
            }
            release();
        }
        signal?.addEventListener('abort', cancel, { once: true });
        try {
            const image = await active.loaded;
            controller.signal.throwIfAborted();
            signal?.throwIfAborted();
            return { image, release };
        } catch (error) {
            release();
            throw error;
        } finally {
            signal?.removeEventListener('abort', cancel);
        }
    }

    return {
        images, read,
        close() {
            if (controller.signal.aborted) return;
            controller.abort();
            api.close(id);
            for (const [index, entry] of entries) {
                if (!entry.refs) entry.bitmap?.close();
                delete images[index];
            }
            entries.clear();
            notify();
        },
    };
}
