import { ipcMain, type WebContents } from 'electron';
import { randomUUID } from 'node:crypto';
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { publishCacheEnd, readCachedFrame, type FrameCache } from '../../../backend/javascript/packages/cv-val/cli/native/frame-cache';
import type { DesktopCli } from './desktop-cli';
import type { NativeAnalysis } from './native-analysis';

interface Session {
  id: string;
  directory: string;
  input: string;
  cache: FrameCache;
  controller: AbortController;
  completion: Promise<void>;
  complete: boolean;
  error?: string;
}

export function registerVideoSessions(cli: DesktopCli, createNative?: () => NativeAnalysis) {
  const sessions = new Map<number, Session>();
  const opening = new Map<number, AbortController>();
  const registered = new WeakSet<WebContents>();
  const remove = (directory: string) => rm(directory, { force: true, recursive: true, maxRetries: 3 });
  function close(owner: number, id?: string) {
    const session = sessions.get(owner);
    if (!session || (id && session.id !== id)) return;
    sessions.delete(owner);
    session.controller.abort();
    void cli.sequence(async () => {
      await session.completion;
      await remove(session.directory);
    }).catch(console.error);
  }
  function get(owner: number, id: string) {
    const session = sessions.get(owner);
    if (!session || session.id !== id) throw new Error('The video session is closed');
    return session;
  }
  function info(session: Session) {
    return { id: session.id, ...session.cache.video, complete: session.complete, error: session.error };
  }

  ipcMain.handle('video:open', async ({ sender }, source: string | Uint8Array) => {
    if (typeof source === 'string' ? !path.isAbsolute(source) : !(source instanceof Uint8Array)) {
      throw new Error('Invalid video source');
    }
    const owner = sender.id;
    if (opening.has(owner)) throw new Error('Video is already opening');
    const controller = new AbortController();
    opening.set(owner, controller);
    if (!registered.has(sender)) {
      registered.add(sender);
      sender.once('destroyed', () => {
        opening.get(owner)?.abort();
        close(owner);
      });
    }
    const first = Promise.withResolvers<ReturnType<typeof info>>();
    let directory: string | undefined;
    let session: Session | undefined;
    try {
      directory = await mkdtemp(path.join(tmpdir(), 'cvval-frames-'));
      const input = typeof source === 'string' ? source : path.join(directory, 'video');
      if (typeof source !== 'string') await writeFile(input, source, { signal: controller.signal });
      const cachePath = path.join(directory, 'frames.rgb');
      const sessionDirectory = directory;
      const notify = () => {
        if (session && !sender.isDestroyed() && sessions.get(owner) === session) sender.send('video:update', info(session));
      };
      const decoder = createNative?.();
      const progress = (count: number) => {
        if (!session) return;
        session.cache.video.frameCount = count;
        notify();
      };
      const ready = (cache: FrameCache) => {
        if (controller.signal.aborted) return;
        close(owner);
        session = { id: randomUUID(), directory: sessionDirectory, input, cache, completion, controller, complete: false };
        sessions.set(owner, session);
        directory = undefined;
        first.resolve(info(session));
      };
      const work = decoder
        ? decoder.request<FrameCache>({ op: 'open-video', input, cachePath }, controller.signal, progress, ready)
        : cli.run<FrameCache>({ op: 'open-video', input, cachePath }, { signal: controller.signal }, progress, ready);
      const completion = work.then(cache => {
        if (!session) throw new Error('No video frame was published');
        session.cache = cache;
        session.complete = true;
        notify();
      }).catch(async error => {
        if (!session) {
          first.reject(error);
          return;
        }
        session.error = error instanceof Error ? error.message : String(error);
        session.complete = true;
        try { await publishCacheEnd(cachePath, session.error); } catch (writeError) { console.error(writeError); }
        notify();
      }).finally(() => decoder?.close());
      return await first.promise;
    } finally {
      opening.delete(owner);
      if (directory) await remove(directory);
    }
  });
  ipcMain.on('video:cancel', ({ sender }) => opening.get(sender.id)?.abort());
  ipcMain.on('video:close', ({ sender }, id: string) => close(sender.id, id));
  ipcMain.handle('video:wait', async ({ sender }, id: string) => {
    const session = get(sender.id, id);
    await session.completion;
    if (session.error) throw new Error(session.error);
    return info(session);
  });
  ipcMain.handle('video:info', ({ sender }, id: string) => info(get(sender.id, id)));
  ipcMain.handle('video:frame', async ({ sender }, id: string, index: number) => {
    const { cache } = get(sender.id, id);
    if (!Number.isInteger(index) || index < 0 || index >= cache.video.frameCount) throw new Error('Invalid frame index');
    const pixels = new Uint8Array(cache.video.width * cache.video.height * 3);
    await using file = await open(cache.file, 'r');
    await readCachedFrame(file, pixels, index);
    return pixels;
  });
  return get;
}
