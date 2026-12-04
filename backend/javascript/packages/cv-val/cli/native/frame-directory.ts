import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { CliException } from '../schema/errors';
import { createFrameCache, type FrameCache } from './frame-cache';
import { decoderProfile, frameManifest, openFrameDirectory } from './frame-manifest';

export async function sourceHash(input: string, signal: AbortSignal) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(input, { signal })) hash.update(chunk);
  return hash.digest('hex');
}

function missing(error: unknown) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}

export async function ensureFrameDirectory(
  input: string, directory: string, signal: AbortSignal,
  { wait = true, ready = () => {}, progress = () => {}, maxBytes = Infinity, hash }: {
    wait?: boolean; ready?: (cache: FrameCache) => void; progress?: (count: number) => void;
    maxBytes?: number; hash?: string;
  } = {},
) {
  const sourceSha256 = await sourceHash(input, signal);
  if (hash !== undefined && sourceSha256 !== hash) throw new Error('Video changed before cache creation');
  const lock = directory + '.lock';
  const conflict = () => new CliException('FRAME_DIRECTORY_CONFLICT', `Frame directory already exists or is in use: ${directory}. Choose another --frames-dir.`);
  async function existing() {
    if (!await lstat(directory).catch(missing)) return;
    const opened = await openFrameDirectory(directory, signal).catch(() => {
      signal.throwIfAborted();
      throw conflict();
    });
    if (opened.sourceSha256 !== sourceSha256 || opened.profile !== decoderProfile) throw conflict();
    if (!wait) throw conflict();
    ready(opened.cache);
    return opened.cache;
  }

  await mkdir(path.dirname(directory), { recursive: true });
  const reused = await existing();
  if (reused) return reused;
  const temporary = directory + '.' + process.pid + '.' + randomUUID() + '.partial';
  try {
    await writeFile(lock, JSON.stringify({ pid: process.pid, temporary }), { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    if (!wait) throw conflict();
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      const completed = await existing();
      if (completed) return completed;
      const owner = await readFile(lock, 'utf8').catch(missing);
      if (owner === undefined) {
        const completedAfterUnlock = await existing();
        if (completedAfterUnlock) return completedAfterUnlock;
        throw new CliException('FRAME_DIRECTORY_WRITE_FAILED', 'Frame writer released its lock without publishing');
      }
      let pid: number | undefined;
      try { pid = JSON.parse(owner).pid; } catch { /* Writer may still be recording ownership. */ }
      if (Number.isSafeInteger(pid) && pid! > 0) {
        try { process.kill(pid!, 0); } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ESRCH') {
            throw new CliException('FRAME_DIRECTORY_WRITE_FAILED', 'Frame writer exited before publishing');
          }
        }
      }
      await delay(100, undefined, { signal });
    }
    throw new CliException('FRAME_DIRECTORY_TIMEOUT', 'Timed out waiting for frame directory');
  }
  try {
    const completed = await existing();
    if (completed) return completed;
    await mkdir(temporary);
    const cache = await createFrameCache(input, path.join(temporary, 'frames.rgb'), signal, ready, progress, maxBytes);
    if (sourceSha256 !== await sourceHash(input, signal)) throw new Error('Video changed during decoding');
    await writeFile(path.join(temporary, 'manifest.json'), JSON.stringify(frameManifest(cache, sourceSha256)), { flag: 'wx', signal });
    await openFrameDirectory(temporary, signal);
    signal.throwIfAborted();
    if (await lstat(directory).catch(missing)) throw conflict();
    await rename(temporary, directory);
    return { ...cache, file: path.join(directory, 'frames.rgb'), complete: true };
  } finally {
    try { await rm(temporary, { recursive: true, force: true }); } finally { await rm(lock, { force: true }); }
  }
}
