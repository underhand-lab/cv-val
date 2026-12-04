import { decodeFrames, probeVideo } from '../wasm/video';

interface Frame {
  pixels: Uint8Array;
  timestampMs: number;
}
interface VideoSource {
  width: number;
  height: number;
  fps: number;
  duration: number;
  backend: 'mediabunny' | 'wasm';
  decodingDevice: 'cpu';
  decodingOutput: 'rgb24-cache';
  frames: AsyncGenerator<Frame, void, unknown>;
  close(): void;
}

let nativeRuntime: Promise<typeof import('mediabunny')> | undefined;
function loadNative() {
  return nativeRuntime ??= Promise.all([import('mediabunny'), import('@mediabunny/server')]).then(([media, server]) => {
    media.Logging.level = media.LogLevel.Silent;
    server.registerMediabunnyServer();
    return media;
  });
}

async function openNative(path: string, limit?: number, signal?: AbortSignal): Promise<VideoSource> {
  const { Input, FilePathSource, ALL_FORMATS, VideoSampleSink } = await loadNative();
  const input = new Input({ source: new FilePathSource(path), formats: ALL_FORMATS });
  const close = () => {
    signal?.removeEventListener('abort', close);
    input.dispose();
  };
  signal?.addEventListener('abort', close, { once: true });
  try {
    signal?.throwIfAborted();
    const track = await input.getPrimaryVideoTrack();
    if (!track || !await track.canDecode()) throw new Error('No supported native video track');
    const width = await track.getDisplayWidth();
    const height = await track.getDisplayHeight();
    if (!width || !height || width * height * 3 > 64 * 1024 ** 2) throw new Error('Unsupported video dimensions');
    const { averagePacketRate } = await track.computePacketStats(120);
    const fps = averagePacketRate > 0 && Number.isFinite(averagePacketRate) ? averagePacketRate : 30;
    const duration = await track.getDurationFromMetadata() ?? 0;
    async function* frames() {
      let count = 0;
      const rgba = new Uint8Array(width * height * 4);
      for await (const sample of new VideoSampleSink(track!).samples()) {
        try {
          signal?.throwIfAborted();
          const transformed = sample.rotation || sample.flip || sample.codedWidth !== width || sample.codedHeight !== height
            ? await sample.transform({ width, height, fit: 'fill' }) : sample;
          try {
            await transformed.copyTo(rgba, { format: 'RGBA' });
            const pixels = new Uint8Array(width * height * 3);
            for (let from = 0, to = 0; to < pixels.length; from += 4, to += 3) {
              pixels[to] = rgba[from];
              pixels[to + 1] = rgba[from + 1];
              pixels[to + 2] = rgba[from + 2];
            }
            yield { pixels, timestampMs: sample.timestamp * 1000 };
          } finally {
            if (transformed !== sample) transformed.close();
          }
        } finally {
          sample.close();
        }
        if (++count === limit) break;
      }
    }
    return { width, height, fps, duration, backend: 'mediabunny', decodingDevice: 'cpu', decodingOutput: 'rgb24-cache', frames: frames(), close };
  } catch (error) {
    close();
    throw error;
  }
}

export async function openVideoSource(path: string, limit?: number, signal?: AbortSignal): Promise<VideoSource> {
  let native: VideoSource | undefined;
  try {
    native = await openNative(path, limit, signal);
    const first = await native.frames.next();
    if (first.done) throw new Error('No native video frames');
    const reader = native.frames;
    return { ...native, frames: (async function* () {
      try {
        yield first.value;
        yield* reader;
      } finally {
        await reader.return(undefined);
      }
    })() };
  } catch {
    await native?.frames.return(undefined);
    native?.close();
    signal?.throwIfAborted();
  }
  const { width, height, fps, duration, timestamps, timestampOriginMs } = await probeVideo(path, signal);
  async function* frames() {
    let index = 0;
    for await (const pixels of decodeFrames(path, width * height * 3, limit, signal)) {
      const time = timestamps[index++];
      if (time === undefined) throw new Error('Unexpected decoded frame count');
      yield { pixels, timestampMs: time + timestampOriginMs };
    }
    if (index !== Math.min(limit ?? Infinity, timestamps.length)) throw new Error('Decoded frame count differs from video metadata');
  }
  return { width, height, fps, duration, backend: 'wasm', decodingDevice: 'cpu', decodingOutput: 'rgb24-cache', frames: frames(), close() {} };
}
