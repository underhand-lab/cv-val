import { createHash } from 'node:crypto';
import { sourceHash } from '../../../backend/javascript/packages/cv-val/cli/native/frame-directory';
import { decoderProfile } from '../../../backend/javascript/packages/cv-val/cli/native/frame-manifest';
import type { FrameCache } from '../../../backend/javascript/packages/cv-val/cli/native/frame-cache';
import { entryLimit, reserveFrameCache } from './frame-cache-store';
import type { DesktopCli } from './desktop-cli';
import type { NativeAnalysis } from './native-analysis';
import type { ServiceVideo } from './frame-service';

export function fitsFrameCache({ width, height, frameCount }: ServiceVideo) {
  return frameCount * (width * height * 3 + 8) <= entryLimit;
}

/** Covers videos whose length was not known before saving. */
export function isCacheLimitError(error: unknown) {
  return error instanceof Error && error.message.endsWith('Decoded video exceeds frame cache limit');
}

/** Saves every frame to the disk cache, which stays reserved until `signal` aborts. */
export async function saveVideo(
  cli: DesktopCli, decoder: NativeAnalysis | undefined, input: string, signal: AbortSignal,
  progress: (count: number) => void, ready: (cache: FrameCache) => void,
): Promise<FrameCache> {
  const finished = Promise.withResolvers<void>();
  try {
    const hash = await sourceHash(input, signal);
    const key = (decoder ? 'ffmpeg' : 'mediabunny') + '-' +
      createHash('sha256').update(hash).update(decoder?.profile ?? decoderProfile).digest('hex');
    const reservation = await reserveFrameCache(key);
    const release = () => {
      void cli.sequence(async () => { await finished.promise; reservation.release(); }).catch(console.error);
    };
    if (signal.aborted) release();
    else signal.addEventListener('abort', release, { once: true });
    signal.throwIfAborted();
    const request = { op: 'save-video' as const, input, cachePath: reservation.directory, maxBytes: entryLimit, sourceSha256: hash };
    const cache = await (decoder
      ? decoder.request<FrameCache>(request, signal, progress, ready)
      : cli.run<FrameCache>(request, { signal }, progress, ready));
    signal.throwIfAborted();
    await reservation.complete(cache.video.frameCount * (cache.video.width * cache.video.height * 3 + 8));
    signal.throwIfAborted();
    return cache;
  } finally {
    decoder?.close();
    finished.resolve();
  }
}
