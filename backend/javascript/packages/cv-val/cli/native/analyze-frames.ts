import { cachedFrames, type FrameCache } from './frame-cache';
import { openVideoSource } from './video-source';
import { CliException } from '../schema/errors';
import type { WasmFrame } from '../../../../models/shared/wasm/instance';

interface FrameSession {
  process(frame: WasmFrame): Promise<unknown>;
  dispose(): Promise<void>;
}

export async function analyzeFrames(
  inputPath: string, id: string, open: (width: number, height: number) => Promise<FrameSession>,
  limit?: number, signal?: AbortSignal, progress?: (current: number) => void, cache?: FrameCache,
) {
  const source = cache ? undefined : await openVideoSource(inputPath, limit, signal);
  const { width, height, fps, duration, backend } = cache?.video ?? source!;
  const frames = cache ? cachedFrames(cache, limit, signal) : source!.frames;
  progress?.(0);
  let session: FrameSession | undefined;
  const results: unknown[] = [];
  const frameTimestampsMs: number[] = [];
  try {
    session = await open(width, height);
    for await (const { pixels, timestampMs } of frames) {
      signal?.throwIfAborted();
      const relative = timestampMs - (frameTimestampsMs[0] ?? timestampMs);
      results.push(await session.process({ pixels, width, height, timestampMs: relative }));
      frameTimestampsMs.push(timestampMs);
      signal?.throwIfAborted();
      progress?.(results.length);
    }
    if (!results.length) throw new CliException('VIDEO_DECODE_ERROR', 'Video contains no frames');
    const span = (frameTimestampsMs.at(-1)! - frameTimestampsMs[0]) / 1000;
    return { id, results, frameTimestampsMs, metadata: { width, height, fps, backend, duration: duration || span + 1 / fps,
      frameCount: results.length, source: inputPath } };
  } finally {
    try { await frames.return(undefined); } finally {
      source?.close();
      await session?.dispose();
    }
  }
}
