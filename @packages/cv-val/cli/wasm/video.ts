import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { CliException } from '../schema/errors';

function decoderError(message: string) {
  return new CliException('VIDEO_DECODE_ERROR', message);
}

function start(program: string, args: string[], signal?: AbortSignal) {
  const tool = process.env[`CV_VAL_${program.toUpperCase()}`] ||
    (process.platform === 'darwin' && ['/opt/homebrew/bin', '/usr/local/bin']
      .map(directory => `${directory}/${program}`).find(existsSync)) || program;
  const child = spawn(tool, args, { stdio: ['ignore', 'pipe', 'pipe'], signal });
  let stderr = '';
  let failure: Error | undefined;
  child.stderr.on('data', chunk => { stderr = (stderr + String(chunk)).slice(-4096); });
  child.on('error', error => { failure = error; });
  const exit = new Promise<number | null>(resolve => child.once('close', resolve));
  return {
    child,
    async check() {
      const status = await exit;
      signal?.throwIfAborted();
      if (failure || status !== 0) throw decoderError(`${program}: ${failure?.message ?? stderr.trim() ?? status}`);
    },
  };
}

interface ProbeFrame { best_effort_timestamp_time?: string }

export async function probeVideo(input: string, signal?: AbortSignal) {
  const { child, check } = start('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-show_frames', '-show_streams',
    '-show_entries', 'stream=width,height,avg_frame_rate,duration:stream_side_data=rotation:frame=best_effort_timestamp_time',
    '-of', 'json', input,
  ], signal);
  const chunks: Buffer[] = [];
  let length = 0;
  try {
    for await (const chunk of child.stdout) {
      length += chunk.length;
      if (length > 64 * 1024 * 1024) throw decoderError('Video metadata exceeds limit');
      chunks.push(chunk);
    }
    await check();
  } finally {
    if (child.exitCode === null) child.kill();
  }
  const probe = JSON.parse(Buffer.concat(chunks).toString('utf8'));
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
  return { width, height, fps, duration: Number(stream.duration) || (last / 1000 + 1 / fps), timestamps };
}

export async function* decodeFrames(input: string, size: number, limit?: number, signal?: AbortSignal) {
  const args = ['-v', 'error', '-nostdin', '-i', input, '-map', '0:v:0', '-fps_mode', 'passthrough'];
  if (limit) args.push('-frames:v', String(limit));
  args.push('-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1');
  const { child, check } = start('ffmpeg', args, signal);
  let pixels = new Uint8Array(size);
  let offset = 0;
  try {
    for await (const chunk of child.stdout) {
      let cursor = 0;
      while (cursor < chunk.length) {
        const count = Math.min(size - offset, chunk.length - cursor);
        pixels.set(chunk.subarray(cursor, cursor + count), offset);
        offset += count;
        cursor += count;
        if (offset !== size) continue;
        yield pixels;
        pixels = new Uint8Array(size);
        offset = 0;
      }
    }
    await check();
    if (offset) throw decoderError('Incomplete RGB frame');
  } finally {
    if (child.exitCode === null) child.kill();
  }
}
