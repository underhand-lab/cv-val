import type { VideoCore, VideoSessionInfo } from '@shared/video-core';
export function getDesktopVideo() {
    const api = (window as Window & { api?: Partial<VideoCore> }).api;
    return api?.video && api.analysis ? api as VideoCore : undefined;
}

export function createDesktopFrameReader(api: VideoCore['video'], session: VideoSessionInfo) {
    const { width, height, frameCount, id } = session;
    const images: ImageBitmap[] = new Array(frameCount);
    const pending = new Map<number, Promise<ImageBitmap>>();
    const cached = new Set<number>();
    let closed = false;

    function read(index: number): Promise<ImageBitmap> {
        if (closed || !Number.isInteger(index) || index < 0 || index >= images.length) {
            return Promise.reject(new Error('Video frame is unavailable'));
        }
        if (images[index]) {
            cached.delete(index);
            cached.add(index);
            return Promise.resolve(images[index]);
        }
        const existing = pending.get(index);
        if (existing) return existing;
        const loading = api.frame(id, index).then(async frame => {
            if (frame instanceof ImageBitmap) return frame;
            const rgb = frame;
            const image = new ImageData(width, height);
            for (let from = 0, to = 0; from < rgb.length; from += 3, to += 4) {
                image.data[to] = rgb[from];
                image.data[to + 1] = rgb[from + 1];
                image.data[to + 2] = rgb[from + 2];
                image.data[to + 3] = 255;
            }
            const bitmap = await createImageBitmap(image);
            if (closed) {
                bitmap.close();
                throw new Error('The video session is closed');
            }
            images[index] = bitmap;
            cached.add(index);
            if (cached.size > 5) {
                const oldest = cached.values().next().value!;
                cached.delete(oldest);
                delete images[oldest];
            }
            return bitmap;
        }).finally(() => pending.delete(index));
        pending.set(index, loading);
        return loading;
    }
    return {
        images, read,
        close() {
            closed = true;
            api.close(id);
            for (const index of cached) {
                delete images[index];
            }
            cached.clear();
        },
    };
}
