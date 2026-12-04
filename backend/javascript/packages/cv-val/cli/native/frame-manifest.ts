import { lstat, open, readFile } from 'node:fs/promises';
import path from 'node:path';
import { readCachedFrame, type FrameCache } from './frame-cache';

export const decoderProfile = 'cvval-rgb24-v1:mediabunny-server-1.66.5:ffmpeg-core-0.12.10';

async function regularFile(file: string) {
  const stat = await lstat(file);
  if (!stat.isFile()) throw new Error(`Expected a regular file: ${file}`);
  return stat.size;
}

export async function openFrameDirectory(directory: string, signal?: AbortSignal) {
  if (!(await lstat(directory)).isDirectory()) throw new Error('Expected a frame directory');
  const manifest = path.join(directory, 'manifest.json');
  if (await regularFile(manifest) > 64 * 1024) throw new Error('Frame manifest is too large');
  const data = JSON.parse(await readFile(manifest, 'utf8'));
  const { width, height, frameCount, fps, durationSeconds, sourceSha256, decoderProfile: profile } = data;
  const size = width * height * 3;
  if (data.version !== 1 || data.state !== 'complete' || data.pixelFormat !== 'rgb24' ||
      data.timestampUnit !== 'ms' || data.orientation !== 'display' ||
      ![width, height, frameCount].every(value => Number.isSafeInteger(value) && value > 0) ||
      size > 64 * 1024 ** 2 || !Number.isSafeInteger(size * frameCount) || !Number.isSafeInteger(frameCount * 8) ||
      !Number.isFinite(fps) || fps <= 0 || !Number.isFinite(durationSeconds) || durationSeconds < 0 ||
      typeof sourceSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sourceSha256) ||
      typeof profile !== 'string' || !profile ||
      !['ffmpeg', 'mediabunny', 'wasm', 'webcodecs'].includes(data.videoBackend) ||
      !['cpu', 'unknown'].includes(data.decodingDevice) || data.decodingOutput !== 'rgb24-cache') {
    throw new Error('Invalid frame directory manifest');
  }
  const file = path.join(directory, 'frames.rgb');
  if (await regularFile(file) !== size * frameCount || await regularFile(file + '.pts') !== frameCount * 8) {
    throw new Error('Invalid RGB or PTS file length');
  }
  await using timestamps = await open(file + '.pts', 'r');
  let previous = -Infinity;
  for (let start = 0; start < frameCount * 8;) {
    signal?.throwIfAborted();
    const chunk = Buffer.allocUnsafe(Math.min(65536, frameCount * 8 - start));
    await readCachedFrame(timestamps, chunk, 0, start);
    for (let offset = 0; offset < chunk.length; offset += 8) {
      const value = chunk.readDoubleLE(offset);
      if (!Number.isFinite(value) || value < previous) throw new Error('Invalid frame timestamps');
      previous = value;
    }
    start += chunk.length;
  }
  const cache: FrameCache = { file, complete: true, video: { width, height, frameCount, fps, duration: durationSeconds,
    backend: data.videoBackend, decodingDevice: data.decodingDevice, decodingOutput: data.decodingOutput } };
  return { cache, sourceSha256, profile };
}

export function frameManifest(cache: FrameCache, sourceSha256: string) {
  const { width, height, frameCount, fps, duration, backend, decodingDevice, decodingOutput } = cache.video;
  return { version: 1, state: 'complete', pixelFormat: 'rgb24', timestampUnit: 'ms', orientation: 'display',
    width, height, frameCount, fps, durationSeconds: duration, sourceSha256, decoderProfile,
    videoBackend: backend, decodingDevice, decodingOutput };
}
