import { decodeFrames, probeVideo } from '../wasm/video';
import { CliException } from '../schema/errors';
import type { WasmFrame } from '@shared/models/wasm/instance';

interface FrameSession {
  process(frame: WasmFrame): Promise<unknown>;
  dispose(): Promise<void>;
}

export async function analyzeFrames(
  inputPath: string, id: string, open: (width: number, height: number) => Promise<FrameSession>,
  limit?: number, signal?: AbortSignal, progress?: (current: number) => void,
) {
  const { timestamps, ...video } = await probeVideo(inputPath, signal);
  const session = await open(video.width, video.height);
  const results: unknown[] = [];
  try {
    for await (const pixels of decodeFrames(inputPath, video.width * video.height * 3, limit, signal)) {
      signal?.throwIfAborted();
      const timestampMs = timestamps[results.length];
      if (timestampMs === undefined) throw new CliException('VIDEO_DECODE_ERROR', 'Unexpected decoded frame count');
      const { width, height } = video;
      results.push(await session.process({ pixels, width, height, timestampMs }));
      signal?.throwIfAborted();
      progress?.(results.length);
    }
    const expected = Math.min(limit ?? timestamps.length, timestamps.length);
    if (results.length !== expected) throw new CliException('VIDEO_DECODE_ERROR', 'Decoded frame count differs from video metadata');
    return { id, results, metadata: { ...video, frameCount: results.length, source: inputPath } };
  } finally {
    await session.dispose();
  }
}
