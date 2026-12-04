import { on } from 'node:events';
import { Worker } from 'node:worker_threads';
import { CliException } from '../schema/errors';

function decoderError(message: string) {
  return new CliException('VIDEO_DECODE_ERROR', message);
}

async function* runDecoder(input: string, method: string, args: string[], signal?: AbortSignal, frameSize?: number) {
  signal?.throwIfAborted();
  const acknowledgement = new Int32Array(new SharedArrayBuffer(4));
  const worker = new Worker(new URL('./ffmpeg-worker.cjs', import.meta.url), {
    workerData: { input, method, args, frameSize, acknowledgement },
  });
  try {
    for await (const [message] of on(worker, 'message', { signal, close: ['exit'] })) {
      if (message.error) throw new Error(message.error);
      yield message;
      if (message.done) return;
      Atomics.add(acknowledgement, 0, 1);
      Atomics.notify(acknowledgement, 0);
    }
    throw new Error('FFmpeg Wasm worker exited before completing');
  } catch (error) {
    signal?.throwIfAborted();
    throw decoderError(error instanceof Error ? error.message : String(error));
  } finally {
    await worker.terminate();
  }
}

interface ProbeFrame { best_effort_timestamp_time?: string }

export async function probeVideo(input: string, signal?: AbortSignal) {
  const args = [
    '-v', 'error', '-select_streams', 'v:0', '-show_frames', '-show_streams',
    '-show_entries', 'stream=width,height,avg_frame_rate,duration:stream_side_data=rotation:frame=best_effort_timestamp_time',
    '-of', 'json', '/input', '-o', '/output',
  ];
  let probe;
  for await (const message of runDecoder(input, 'ffprobe', args, signal)) probe = message.probe;
  const stream = probe.streams?.[0];
  if (!stream || !Array.isArray(probe.frames) || !probe.frames.length) throw decoderError('Video contains no frames');
  const [num, den] = String(stream.avg_frame_rate).split('/').map(Number);
  const fps = num / den;
  const rotation = Number(stream.side_data_list?.[0]?.rotation ?? 0);
  const swap = Math.abs(rotation % 180) === 90;
  const width = Number(swap ? stream.height : stream.width);
  const height = Number(swap ? stream.width : stream.height);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
      width * height * 3 > 64 * 1024 * 1024 || !Number.isFinite(fps) || fps <= 0 ||
      !Number.isFinite(rotation) || rotation % 90 !== 0) throw decoderError('Unsupported video dimensions, rotation or frame rate');
  const frames: ProbeFrame[] = probe.frames;
  const first = Number(frames[0].best_effort_timestamp_time);
  let last = -1;
  const timestamps = frames.map((frame, index) => {
    const time = (Number(frame.best_effort_timestamp_time) - first) * 1000;
    const next = Number.isFinite(time) && time > last ? time : Math.max(index * 1000 / fps, last + 0.001);
    last = next;
    return next;
  });
  return { width, height, fps, timestampOriginMs: Number.isFinite(first) ? first * 1000 : 0, duration: Number(stream.duration) || (last / 1000 + 1 / fps), timestamps };
}

export async function* decodeFrames(input: string, size: number, limit?: number, signal?: AbortSignal) {
  const args = ['-v', 'error', '-nostdin', '-i', '/input', '-map', '0:v:0', '-fps_mode', 'passthrough'];
  if (limit) args.push('-frames:v', String(limit));
  args.push('-pix_fmt', 'rgb24', '-f', 'rawvideo', '/output');
  for await (const message of runDecoder(input, 'exec', args, signal, size)) {
    if (message.pixels) yield message.pixels;
  }
}
