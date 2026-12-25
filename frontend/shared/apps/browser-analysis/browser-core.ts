import { ALL_FORMATS, BlobSource, CanvasSink, EncodedPacketSink, Input, type InputVideoTrack } from 'mediabunny';
import type { VideoCore, VideoSessionInfo } from '@shared/video-core';
import { errorMessage } from '@shared/utils/error-message';
import { createOpfsFrameStore } from './opfs-frame-store';
import { createPresentationOrder } from './presentation-order';

type StoredFrame = { timestampMs: number; bitmap?: ImageBitmap; slot?: number };

interface Session {
    info: VideoSessionInfo;
    input: Input;
    frames: StoredFrame[];
    store?: ReturnType<typeof createOpfsFrameStore>;
    finishing?: Promise<void>;
    reused?: boolean;
    changed: ReturnType<typeof Promise.withResolvers<void>>;
    decoded: Promise<void>;
    closed: boolean;
}

export function createBrowserCore(): VideoCore {
    let session: Session | undefined;
    let opening: Input | undefined;
    let openingStore: Session['store'];
    let job: AbortController | undefined;
    let counter = 0;
    const updates = new Set<(info: VideoSessionInfo) => void>();
    const progresses = new Set<(current: number, provider?: 'webgpu' | 'webgl' | 'wasm') => void>();

    function get(id: string) {
        if (!session || session.info.id !== id) throw new Error('The video session is closed');
        return session;
    }

    function notify(current: Session) {
        current.changed.resolve();
        current.changed = Promise.withResolvers<void>();
        if (!current.closed) updates.forEach(listener => listener({ ...current.info }));
    }

    async function waitForFrame(current: Session, index: number, signal?: AbortSignal) {
        if (!Number.isSafeInteger(index) || index < 0) throw new Error('Invalid video frame index');
        for (;;) {
            signal?.throwIfAborted();
            if (current.closed) throw new Error('The video session is closed');
            if (current.info.error) throw new Error(current.info.error);
            const frame = current.frames[index];
            if (current.store && (frame || current.reused && index < current.info.frameCount)) {
                await current.finishing;
                signal?.throwIfAborted();
                const { width, height } = current.info;
                const stored = await current.store.read(current.info.complete || current.finishing ? index : frame.slot!);
                return { ...stored, width, height };
            }
            if (frame?.bitmap) return { bitmap: frame.bitmap, timestampMs: frame.timestampMs };
            if (current.info.complete) return;
            await current.changed.promise;
        }
    }

    function cancelAnalysis() {
        job?.abort(new Error('Processing cancelled'));
        if (session) notify(session);
    }

    function close(current: Session) {
        cancelAnalysis();
        current.closed = true;
        current.input.dispose();
        current.frames.forEach(({ bitmap }) => bitmap?.close());
        current.store?.close();
        notify(current);
    }

    async function decode(current: Session, track: InputVideoTrack, first: ReturnType<typeof Promise.withResolvers<void>>) {
        let lastReport = 0;
        let phase = 'Could not read video packet timestamps';
        type Decoded = StoredFrame & { timestampUs: number; duration: number };
        let order: ReturnType<typeof createPresentationOrder<Decoded>> | undefined;
        const publish = (frames: Iterable<Decoded>) => {
            for (const { bitmap, slot, timestampMs, duration } of frames) {
                current.frames.push({ bitmap, slot, timestampMs });
                current.info.frameCount = current.frames.length;
                current.info.duration = Math.max(current.info.duration,
                    timestampMs / 1000 + duration - current.frames[0].timestampMs / 1000);
                first.resolve();
            }
            if (performance.now() - lastReport >= 100) {
                notify(current);
                lastReport = performance.now();
            } else {
                current.changed.resolve();
                current.changed = Promise.withResolvers<void>();
            }
        };
        try {
            const resolution = await track.getTimeResolution();
            const packetTimes: number[] = [];
            for await (const packet of new EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true })) {
                if (current.closed) return;
                // Match the decoder's rounding to the track time resolution.
                packetTimes.push(Math.round(Math.round(packet.timestamp * resolution) / resolution * 1_000_000));
            }
            order = createPresentationOrder<Decoded>(packetTimes);
            const slots = new Map<number, { next: number; end: number }>();
            if (current.store) {
                for (const [index, time] of packetTimes.entries()) {
                    const range = slots.get(time);
                    if (range) range.end++;
                    else slots.set(time, { next: index, end: index + 1 });
                }
            }
            let extra = packetTimes.length;
            phase = 'Could not decode video frames';
            for await (const { canvas, timestamp, duration } of new CanvasSink(track).canvases()) {
                if (current.closed) return;
                const timestampUs = Math.round(timestamp * 1_000_000);
                if (!Number.isSafeInteger(timestampUs)) throw new Error('Invalid decoded frame timestamp');
                const timestampMs = timestampUs / 1000;
                if (current.store) {
                    const range = slots.get(timestampUs);
                    const slot = range && range.next < range.end ? range.next++ : extra++;
                    const context = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
                    if (!context) throw new Error('Could not read decoded frame');
                    const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
                    const rgb = new Uint8Array(canvas.width * canvas.height * 3);
                    for (let from = 0, to = 0; to < rgb.length; from += 4, to += 3) {
                        rgb[to] = rgba[from];
                        rgb[to + 1] = rgba[from + 1];
                        rgb[to + 2] = rgba[from + 2];
                    }
                    await current.store.write(slot, timestampMs, rgb);
                    if (current.closed) return;
                    order.push({ slot, timestampMs, timestampUs, duration });
                } else {
                    const bitmap = await createImageBitmap(canvas);
                    if (current.closed) {
                        bitmap.close();
                        return;
                    }
                    try { order.push({ bitmap, timestampMs, timestampUs, duration }); }
                    catch (error) { bitmap.close(); throw error; }
                }
                publish(order.ready());
            }
            publish(order.finish());
            if (!current.frames.length) throw new Error('Video contains no frames');
            if (current.store) {
                current.finishing = current.store.finish(current.frames.map(frame => frame.slot!), current.info);
                await current.finishing;
            }
        } catch (error) {
            current.info.error = errorMessage(error, phase);
            current.store?.close();
            first.reject(error instanceof Event ? new Error(current.info.error, { cause: error }) : error);
        } finally {
            order?.close(({ bitmap }) => bitmap?.close());
            current.info.complete = true;
            current.input.dispose();
            notify(current);
        }
    }

    return {
        video: {
            async open(file) {
                if (opening) throw new Error('Video is already opening');
                if (session) { close(session); session = undefined; }
                const input = opening = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
                let current: Session | undefined;
                try {
                    const track = await input.getPrimaryVideoTrack();
                    if (!track || !await track.canDecode()) throw new Error('No supported video track');
                    const [width, height, stats, duration] = await Promise.all([
                        track.getDisplayWidth(), track.getDisplayHeight(),
                        track.computePacketStats(120), track.getDurationFromMetadata(),
                    ]);
                    if (opening !== input) throw new Error('Processing cancelled');
                    const info: VideoSessionInfo = { id: String(++counter), width, height, duration: duration ?? 0,
                        fps: stats.averagePacketRate || 30, frameCount: 0, complete: false, backend: 'webcodecs' as const,
                        decodingDevice: 'unknown' as const, decodingOutput: 'image-bitmap' as const };
                    current = { info, input, frames: [], changed: Promise.withResolvers<void>(), decoded: Promise.resolve(), closed: false };
                    if (!navigator.storage?.getDirectory || !navigator.locks) info.cacheDisabled = true;
                    else {
                        current.store = openingStore = createOpfsFrameStore();
                        const cached = await current.store.open(file, width, height);
                        openingStore = undefined;
                        if (cached.disabled) {
                            current.store.close();
                            current.store = undefined;
                            info.cacheDisabled = true;
                        } else {
                            current.info.decodingOutput = 'rgb24-cache';
                            if (cached.count) {
                                Object.assign(info, { frameCount: cached.count, fps: cached.fps, duration: cached.duration, complete: true });
                                current.reused = true;
                                input.dispose();
                            }
                        }
                    }
                    if (!current.reused) {
                        const first = Promise.withResolvers<void>();
                        current.decoded = decode(current, track, first);
                        await first.promise;
                    }
                    if (opening !== input) throw new Error('Processing cancelled');
                    session = current;
                    return { ...info };
                } catch (error) {
                    if (current) close(current);
                    else input.dispose();
                    throw error;
                } finally {
                    if (opening === input) { opening = undefined; openingStore = undefined; }
                }
            },
            async frame(id, index) {
                const frame = await waitForFrame(get(id), index);
                if (!frame) throw new Error('Video frame is unavailable');
                return 'rgb' in frame ? frame.rgb : createImageBitmap(frame.bitmap);
            },
            async frameTime(id, index) {
                const current = get(id);
                const frame = current.frames[index] ?? await waitForFrame(current, index);
                const first = current.frames[0] ?? await waitForFrame(current, 0);
                if (!frame || !first) throw new Error('Video frame is unavailable');
                return (frame.timestampMs - first.timestampMs) / 1000;
            },
            async info(id) { return { ...get(id).info }; },
            async wait(id) {
                const current = get(id);
                await current.decoded;
                if (current.info.error) throw new Error(current.info.error);
                return { ...current.info };
            },
            close(id) {
                if (session?.info.id !== id) return;
                close(session);
                session = undefined;
            },
            cancel() {
                const input = opening;
                opening = undefined;
                openingStore?.close();
                openingStore = undefined;
                input?.dispose();
            },
            onUpdate(listener) { updates.add(listener); return () => { updates.delete(listener); }; },
        },
        analysis: {
            async runSession(id, type, model) {
                if (type !== 'pipeline') throw new Error('Only v3 model packages are supported');
                const current = get(id);
                if (job) throw new Error('Analysis is already running');
                const controller = job = new AbortController();
                try {
                    const { runBrowserPipeline } = await import('./browser-pipeline');
                    const pipeline = await runBrowserPipeline(model,
                        index => waitForFrame(current, index, controller.signal),
                        (count, provider) => progresses.forEach(report => report(count, provider)), controller.signal);
                    return { results: pipeline.frames, pipeline, pluginErrors: pipeline.pluginErrors, sessionId: id };
                } catch (error) {
                    if (error instanceof Event) throw new Error(errorMessage(error, `Analysis failed for model ${model}`), { cause: error });
                    throw error;
                } finally {
                    job = undefined;
                }
            },
            cancel: cancelAnalysis,
            onProgress(listener) { progresses.add(listener); return () => { progresses.delete(listener); }; },
        },
    };
}
