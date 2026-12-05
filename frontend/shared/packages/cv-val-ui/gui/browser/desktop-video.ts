import type { VideoCore, VideoSessionInfo } from '@shared/video-core';
import type { VideoFrameLease } from '@backend/cv-val/core/data/cvval-data';

export function getDesktopVideo() {
    const api = (window as Window & { api?: Partial<VideoCore> }).api;
    return api?.video && api.analysis ? api as VideoCore : undefined;
}

export function createDesktopFrameReader(api: VideoCore['video'], session: VideoSessionInfo) {
    const { width, height, frameCount, id, frameToken } = session;
    const images: ImageBitmap[] = new Array(frameCount);
    const entries = new Map<number, { refs: number; loaded: Promise<ImageBitmap>; bitmap?: ImageBitmap }>();
    const controller = new AbortController();
    let changed = Promise.withResolvers<void>();
    function notify() {
        changed.resolve();
        changed = Promise.withResolvers<void>();
    }

    async function load(index: number) {
        let frame: Uint8Array | ImageBitmap;
        if (frameToken) {
            const response = await fetch(`cvval-frame://cache/${frameToken}/${index}`, { signal: controller.signal });
            if (!response.ok) throw new Error('Video frame is unavailable');
            frame = new Uint8Array(await response.arrayBuffer());
        } else {
            frame = await api.frame!(id, index);
        }
        if (frame instanceof ImageBitmap) return frame;
        if (frame.length !== width * height * 3) throw new Error('Invalid RGB frame length');
        const image = new ImageData(width, height);
        for (let from = 0, to = 0; from < frame.length; from += 3, to += 4) {
            image.data[to] = frame[from];
            image.data[to + 1] = frame[from + 1];
            image.data[to + 2] = frame[from + 2];
            image.data[to + 3] = 255;
        }
        return createImageBitmap(image);
    }

    async function read(index: number): Promise<VideoFrameLease> {
        if (!Number.isSafeInteger(index) || index < 0 || index >= images.length) throw new Error('Video frame is unavailable');
        while (!entries.has(index) && entries.size >= 5) {
            controller.signal.throwIfAborted();
            const evict = [...entries].find(([, entry]) => entry.refs === 0);
            if (evict) {
                evict[1].bitmap?.close();
                entries.delete(evict[0]);
                delete images[evict[0]];
            } else await changed.promise;
        }
        controller.signal.throwIfAborted();
        let entry = entries.get(index);
        if (!entry) {
            const created = { refs: 0, loaded: load(index), bitmap: undefined as ImageBitmap | undefined };
            created.loaded = created.loaded.then(bitmap => {
                if (controller.signal.aborted) {
                    if (!created.refs) bitmap.close();
                } else images[index] = bitmap;
                created.bitmap = bitmap;
                return bitmap;
            }).catch(error => { entries.delete(index); notify(); throw error; });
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
        try {
            const image = await active.loaded;
            controller.signal.throwIfAborted();
            return { image, release };
        } catch (error) {
            release();
            throw error;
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
