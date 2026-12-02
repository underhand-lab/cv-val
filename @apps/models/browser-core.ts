import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import type { VideoCore, VideoSessionInfo } from '@shared/video-core';
import type { IDetector } from '@cv-val/core/detector/detector';
import type { openAnalysisDetector } from './desktop';

interface Session {
    info: VideoSessionInfo;
    input: Input;
    frames: { bitmap: ImageBitmap; timestampMs: number }[];
    changed: ReturnType<typeof Promise.withResolvers<void>>;
    decoded: Promise<void>;
    closed: boolean;
}

export function createBrowserCore(
    openModel: (type: string, model: string) => ReturnType<typeof openAnalysisDetector>,
): VideoCore {
    let session: Session | undefined;
    let opening: Input | undefined;
    let job: AbortController | undefined;
    let detector: IDetector | undefined;
    let counter = 0;
    const updates = new Set<(info: VideoSessionInfo) => void>();
    const progresses = new Set<(current: number) => void>();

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
            if (frame || current.info.complete) return frame;
            await current.changed.promise;
        }
    }

    function cancelAnalysis() {
        job?.abort(new Error('Processing cancelled'));
        detector?.cancel?.();
        if (session) notify(session);
    }

    function close(current: Session) {
        cancelAnalysis();
        current.closed = true;
        current.input.dispose();
        current.frames.forEach(({ bitmap }) => bitmap.close());
        notify(current);
    }

    async function decode(current: Session, sink: CanvasSink, first: ReturnType<typeof Promise.withResolvers<void>>) {
        let lastReport = 0;
        try {
            // CanvasSink orders frames by presentation timestamp, including reordered B-frames.
            // Publish indices in that order, after the bitmap for each index is ready.
            for await (const { canvas, timestamp, duration } of sink.canvases()) {
                if (current.closed) break;
                const timestampMs = timestamp * 1000;
                if (!Number.isFinite(timestampMs) || timestampMs < (current.frames.at(-1)?.timestampMs ?? -Infinity)) {
                    throw new Error('Video decoder returned a frame outside presentation order');
                }
                const bitmap = await createImageBitmap(canvas);
                if (current.closed) {
                    bitmap.close();
                    break;
                }
                current.frames.push({ bitmap, timestampMs });
                current.info.frameCount = current.frames.length;
                current.info.duration = Math.max(current.info.duration, timestamp + duration - current.frames[0].timestampMs / 1000);
                first.resolve();
                if (performance.now() - lastReport >= 100) {
                    notify(current);
                    lastReport = performance.now();
                } else {
                    current.changed.resolve();
                    current.changed = Promise.withResolvers<void>();
                }
            }
            if (!current.frames.length) throw new Error('Video contains no frames');
        } catch (error) {
            current.info.error = error instanceof Error ? error.message : String(error);
            first.reject(error);
        } finally {
            current.info.complete = true;
            current.input.dispose();
            notify(current);
        }
    }

    return {
        video: {
            async open(file) {
                if (opening) throw new Error('Video is already opening');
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
                    const info = { id: String(++counter), width, height, duration: duration ?? 0,
                        fps: stats.averagePacketRate || 30, frameCount: 0, complete: false, backend: 'webcodecs' as const };
                    current = { info, input, frames: [], changed: Promise.withResolvers<void>(), decoded: Promise.resolve(), closed: false };
                    const first = Promise.withResolvers<void>();
                    current.decoded = decode(current, new CanvasSink(track), first);
                    await first.promise;
                    if (opening !== input) throw new Error('Processing cancelled');
                    if (session) close(session);
                    session = current;
                    return { ...info };
                } catch (error) {
                    if (current) close(current);
                    else input.dispose();
                    throw error;
                } finally {
                    if (opening === input) opening = undefined;
                }
            },
            async frame(id, index) {
                const frame = await waitForFrame(get(id), index);
                if (!frame) throw new Error('Video frame is unavailable');
                return frame.bitmap;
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
                input?.dispose();
            },
            onUpdate(listener) { updates.add(listener); return () => { updates.delete(listener); }; },
        },
        analysis: {
            async runSession(id, type, model) {
                const current = get(id);
                if (job) throw new Error('Analysis is already running');
                const controller = job = new AbortController();
                const results: unknown[] = [];
                try {
                    if (type === 'pipeline') {
                        const { runBrowserPipeline } = await import('./browser-pipeline');
                        const pipeline = await runBrowserPipeline(model,
                            index => waitForFrame(current, index, controller.signal),
                            count => progresses.forEach(report => report(count)), controller.signal);
                        return { results: pipeline.frames, pipeline };
                    }
                    const lease = await openModel(type, model);
                    detector = lease.detector;
                    try {
                        controller.signal.throwIfAborted();
                        progresses.forEach(report => report(0));
                        await detector.initialize();
                        let lastTimestampMs = -1;
                        for (let index = 0; ; index++) {
                            const frame = await waitForFrame(current, index, controller.signal);
                            controller.signal.throwIfAborted();
                            if (!frame) break;
                            const relativeMs = Math.round(frame.timestampMs - current.frames[0].timestampMs);
                            // Inference backends require strictly increasing millisecond timestamps.
                            lastTimestampMs = Math.max(relativeMs, lastTimestampMs + 1);
                            results.push(await detector.process(frame.bitmap, lastTimestampMs));
                            controller.signal.throwIfAborted();
                            progresses.forEach(report => report(results.length));
                        }
                    } catch (error) {
                        detector.cancel?.();
                        throw error;
                    } finally {
                        try { await lease.detector.dispose(); } finally { await lease.release(); }
                    }
                    return { results };
                } finally {
                    detector = undefined;
                    job = undefined;
                }
            },
            cancel: cancelAnalysis,
            onProgress(listener) { progresses.add(listener); return () => { progresses.delete(listener); }; },
        },
    };
}
