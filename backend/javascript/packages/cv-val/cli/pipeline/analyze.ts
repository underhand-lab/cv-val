import { Worker } from 'node:worker_threads';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { PipelineManifest } from '@backend/pipeline/manifest';
import { validatePipelineResult, type PipelineResult } from '@backend/pipeline/result';
import { cachedFrames, type FrameCache } from '../native/frame-cache';
import { openVideoSource } from '../native/video-source';

function exchange(worker: Worker, request: unknown, signal: AbortSignal, transfer: ArrayBuffer[] = []) {
  signal.throwIfAborted();
  return new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error('Pipeline worker timed out')), 60_000);
    const abort = () => finish(signal.reason);
    const exit = (code: number) => finish(new Error(`Pipeline worker exited (${code})`));
    const message = (reply: { error?: string; value?: unknown }) =>
      reply.error ? finish(new Error(reply.error)) : finish(undefined, reply.value);
    function finish(error?: unknown, value?: unknown) {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      worker.off('message', message);
      worker.off('error', finish);
      worker.off('exit', exit);
      if (error !== undefined) reject(error);
      else resolve(value);
    }
    worker.once('message', message);
    worker.once('error', finish);
    worker.once('exit', exit);
    signal.addEventListener('abort', abort, { once: true });
    try { worker.postMessage(request, transfer); } catch (error) { finish(error); }
  });
}

export async function analyzePipeline(
  input: string, manifest: PipelineManifest, assets: Record<string, string>, entry: URL,
  limit: number | undefined, signal: AbortSignal, cache?: FrameCache,
  progress?: (current: number, total: number) => void,
) {
  const scope = new AbortController();
  const abort = () => scope.abort(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
  let worker: Worker | undefined;
  let opening: ReturnType<typeof openVideoSource> | undefined;
  let source: Awaited<ReturnType<typeof openVideoSource>> | undefined;
  try {
    worker = new Worker(entry);
    const preparing = exchange(worker, { manifest, assets }, scope.signal);
    opening = cache ? undefined : openVideoSource(input, limit, scope.signal);
    const [targets, opened] = await Promise.all([preparing, opening]);
    source = opened;
    const { width, height } = cache?.video ?? opened!;
    const total = cache?.complete ? Math.min(limit ?? cache.video.frameCount, cache.video.frameCount) : (limit ?? 0);
    progress?.(0, total);
    const result: PipelineResult = {
      schemaVersion: 1, packageId: manifest.id, packageVersion: manifest.version,
      targets: targets as PipelineResult['targets'], frames: [],
    };
    let origin: number | undefined;
    let resultBytes = 0;
    for await (const { pixels, timestampMs } of (cache ? cachedFrames(cache, limit, scope.signal) : opened!.frames)) {
      scope.signal.throwIfAborted();
      origin ??= timestampMs;
      const frameIndex = result.frames.length;
      const timestampUs = Math.round((timestampMs - origin) * 1000);
      const bytes = Uint8Array.from(pixels);
      const observations = await exchange(worker, {
        pixels: bytes, width, height, frameIndex, timestampUs,
      }, scope.signal, [bytes.buffer]);
      const frame = { frameIndex, timestampUs, targets: observations as PipelineResult['frames'][number]['targets'] };
      resultBytes += Buffer.byteLength(JSON.stringify(frame));
      if (resultBytes > 128 * 1024 * 1024) throw new Error('Pipeline result exceeds size limit');
      result.frames.push(frame);
      progress?.(result.frames.length, total);
    }
    if (!result.frames.length) throw new Error('Video contains no frames');
    validatePipelineResult(result, manifest, new Map(Object.entries(result.targets)));
    return result;
  } finally {
    signal.removeEventListener('abort', abort);
    scope.abort();
    try {
      const opened = source ?? await opening?.catch(() => undefined);
      try { await opened?.frames.return(undefined); } finally { opened?.close(); }
    } finally {
      await worker?.terminate();
    }
  }
}

export async function writePipelineResult(result: PipelineResult, output: string, cwd: string, signal: AbortSignal) {
  const destination = path.resolve(cwd, output);
  await mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(result), { flag: 'wx', signal });
    signal.throwIfAborted();
    await rename(temporary, destination);
    return destination;
  } finally { await rm(temporary, { force: true }); }
}
