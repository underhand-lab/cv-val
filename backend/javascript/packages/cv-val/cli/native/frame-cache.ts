import { open, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { openVideoSource } from './video-source';

import type { VideoSessionMetadata } from '../../core/video-session';
export type { VideoSessionMetadata } from '../../core/video-session';

export interface FrameCache {
  file: string;
  complete?: boolean;
  video: VideoSessionMetadata;
}

export async function createFrameCache(
  input: string, file: string, signal: AbortSignal,
  ready: (cache: FrameCache) => void, progress: (count: number) => void, maxBytes = 8 * 1024 ** 3,
): Promise<FrameCache> {
  const source = await openVideoSource(input, undefined, signal);
  const { width, height, fps, duration, backend, decodingDevice, decodingOutput } = source;
  let frameCount = 0;
  let firstTimestamp = 0;
  let lastTimestamp = 0;
  let lastUpdate = 0;
  try {
    await using frames = await open(file, 'wx');
    await using timestamps = await open(file + '.pts', 'wx');
    const timestamp = Buffer.alloc(8);
    for await (const { pixels, timestampMs } of source.frames) {
      signal.throwIfAborted();
      if (pixels.length !== width * height * 3 || !Number.isFinite(timestampMs) ||
          (frameCount > 0 && timestampMs < lastTimestamp)) throw new Error('Invalid decoded frame');
      if ((frameCount + 1) * (pixels.length + 8) > maxBytes) throw new Error('Decoded video exceeds frame cache limit');
      await frames.writeFile(pixels);
      timestamp.writeDoubleLE(timestampMs);
      await timestamps.writeFile(timestamp);
      if (++frameCount === 1) {
        firstTimestamp = timestampMs;
        ready({ file, video: { width, height, fps, duration, frameCount, backend, decodingDevice, decodingOutput } });
      }
      lastTimestamp = timestampMs;
      if (Date.now() - lastUpdate >= 100) {
        progress(frameCount);
        lastUpdate = Date.now();
      }
    }
    if (!frameCount) throw new Error('Video contains no frames');
    return { file, video: { width, height, fps, duration: duration || (lastTimestamp - firstTimestamp) / 1000 + 1 / fps,
      frameCount, backend, decodingDevice, decodingOutput } };
  } finally {
    try { await source.frames.return(undefined); } finally { source.close(); }
  }
}

export async function publishCacheEnd(file: string, error?: string) {
  const { rename } = await import('node:fs/promises');
  await writeFile(file + '.ending', JSON.stringify({ error }));
  await rename(file + '.ending', file + '.end');
}

export async function* cachedFrames(cache: FrameCache, limit?: number, signal?: AbortSignal) {
  const size = cache.video.width * cache.video.height * 3;
  await using frames = await open(cache.file, 'r');
  await using timestamps = await open(cache.file + '.pts', 'r');
  const timestamp = Buffer.alloc(8);
  for (let index = 0; index < Math.min(limit ?? Infinity, cache.complete ? cache.video.frameCount : Infinity); index++) {
    signal?.throwIfAborted();
    // The writer publishes timestamps only after the corresponding RGB bytes are ready.
    while ((await timestamps.stat()).size < (index + 1) * timestamp.length) {
      const end = await readFile(cache.file + '.end', 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return undefined;
      });
      if (end !== undefined) {
        const { error } = JSON.parse(end);
        if (error) throw new Error(error);
        if ((await timestamps.stat()).size < (index + 1) * timestamp.length) return;
        break;
      }
      await delay(20, undefined, { signal });
    }
    const pixels = new Uint8Array(size);
    await readCachedFrame(timestamps, timestamp, index);
    await readCachedFrame(frames, pixels, index);
    yield { pixels, timestampMs: timestamp.readDoubleLE() };
  }
}

export async function readCachedFrame(file: Awaited<ReturnType<typeof open>>, pixels: Uint8Array, index: number, position = index * pixels.length) {
  let offset = 0;
  while (offset < pixels.length) {
    const { bytesRead } = await file.read(pixels, offset, pixels.length - offset, position + offset);
    if (!bytesRead) throw new Error('Incomplete cached frame');
    offset += bytesRead;
  }
}
