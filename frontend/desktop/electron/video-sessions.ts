import { handleVideoRequest, sendVideoEvent } from './video-ipc-main';
import { videoIpc } from './video-ipc';
import { registerCompatibilitySessions } from './compat-sessions';
import { app, ipcMain, session as electronSession, type Session as ElectronSession, type WebContents } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sourceHash } from '../../../backend/javascript/packages/cv-val/cli/native/frame-directory';
import { decoderProfile } from '../../../backend/javascript/packages/cv-val/cli/native/frame-manifest';
import { readCachedFrame, type FrameCache } from '../../../backend/javascript/packages/cv-val/cli/native/frame-cache';
import { entryLimit, reserveFrameCache } from './frame-cache-store';
import type { DesktopCli } from './desktop-cli';
import type { NativeAnalysis } from './native-analysis';

interface Session {
  id: string;
  token: string;
  partition: ElectronSession;
  cache: FrameCache;
  controller: AbortController;
  completion: Promise<void>;
  complete: boolean;
  error?: string;
}

export function registerVideoSessions(cli: DesktopCli, createNative?: () => NativeAnalysis) {
  const sessions = new Map<number, Session>();
  const tokens = new Map<string, Session>();
  const opening = new Map<number, AbortController>();
  const registered = new WeakSet<WebContents>();
  const partitions = new WeakSet<ElectronSession>();
  function close(owner: number, id?: string) {
    const session = sessions.get(owner);
    if (!session || (id && session.id !== id)) return;
    sessions.delete(owner);
    tokens.delete(session.token);
    session.controller.abort(new Error('Processing cancelled'));
  }
  function get(owner: number, id: string) {
    const session = sessions.get(owner);
    if (!session || session.id !== id) throw new Error('The video session is closed');
    return session;
  }
  function info(session: Session) {
    return { id: session.id, frameToken: session.token, ...session.cache.video, complete: session.complete, error: session.error };
  }

  function registerProtocol(partition: ElectronSession) {
    if (partitions.has(partition)) return;
    partitions.add(partition);
    const headers = { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' };
    partition.protocol.handle('cvval-frame', async request => {
      const url = new URL(request.url);
      const match = /^\/([0-9a-f-]+)\/(0|[1-9]\d*)$/.exec(url.pathname);
      const session = match && tokens.get(match[1]);
      if (request.method !== 'GET' || url.host !== 'cache' || !session || session.partition !== partition) {
        return new Response(null, { status: 404, headers });
      }
      const index = Number(match[2]);
      if (!Number.isSafeInteger(index) || index >= session.cache.video.frameCount) return new Response(null, { status: 404, headers });
      try {
        const pixels = new Uint8Array(session.cache.video.width * session.cache.video.height * 3);
        const file = session.cache.file;
        const handle = await open(file, 'r').catch(async error => {
          if (error.code !== 'ENOENT' || (file === session.cache.file && session.complete)) throw error;
          await session.completion;
          if (session.error) throw new Error(session.error);
          return open(session.cache.file, 'r');
        });
        try { await readCachedFrame(handle, pixels, index); } finally { await handle.close(); }
        session.controller.signal.throwIfAborted();
        return new Response(pixels, { headers: {
          ...headers, 'Content-Type': 'application/octet-stream',
        } });
      } catch {
        return new Response(null, { status: 404, headers });
      }
    });
  }

  registerProtocol(electronSession.defaultSession);
  app.on('session-created', registerProtocol);

  async function openVideo(sender: WebContents, source: string | Uint8Array) {
    if (typeof source === 'string' ? !path.isAbsolute(source) : !(source instanceof Uint8Array)) throw new Error('Invalid video source');
    const owner = sender.id;
    if (opening.has(owner)) throw new Error('Video is already opening');
    const controller = new AbortController();
    opening.set(owner, controller);
    const partition = sender.session;
    registerProtocol(partition);
    if (!registered.has(sender)) {
      registered.add(sender);
      sender.once('destroyed', () => {
        opening.get(owner)?.abort();
        close(owner);
      });
    }
    close(owner);
    let temporary: string | undefined;
    let release: (() => void) | undefined;
    const first = Promise.withResolvers<ReturnType<typeof info>>();
    let session: Session | undefined;
    try {
      if (typeof source !== 'string') temporary = await mkdtemp(path.join(tmpdir(), 'cvval-video-'));
      const input = typeof source === 'string' ? source : path.join(temporary!, 'video');
      if (typeof source !== 'string') await writeFile(input, source, { signal: controller.signal });
      const decoder = createNative?.();
      const engine = decoder ? 'ffmpeg' : 'mediabunny';
      const hash = await sourceHash(input, controller.signal);
      const profile = decoder?.profile ?? decoderProfile;
      const key = engine + '-' + createHash('sha256').update(hash).update(profile).digest('hex');
      const reservation = await reserveFrameCache(key);
      release = reservation.release;
      controller.signal.throwIfAborted();
      const notify = () => {
        if (session && !sender.isDestroyed() && sessions.get(owner) === session) sendVideoEvent(sender, videoIpc.update, info(session));
      };
      const progress = (count: number) => {
        if (!session) return;
        session.cache.video.frameCount = count;
        notify();
      };
      const ready = (cache: FrameCache) => {
        if (controller.signal.aborted || session) return;
        session = { id: randomUUID(), token: randomUUID(), partition, cache, completion, controller, complete: !!cache.complete };
        sessions.set(owner, session);
        tokens.set(session.token, session);
        const retained = release;
        release = undefined;
        controller.signal.addEventListener('abort', () => {
          void cli.sequence(async () => { await completion; retained?.(); }).catch(console.error);
        }, { once: true });
        first.resolve(info(session));
      };
      const request = { op: 'save-video' as const, input, cachePath: reservation.directory, maxBytes: entryLimit, sourceSha256: hash };
      const work = decoder
        ? decoder.request<FrameCache>(request, controller.signal, progress, ready)
        : cli.run<FrameCache>(request, { signal: controller.signal }, progress, ready);
      const scratch = temporary;
      temporary = undefined;
      const completion = work.then(async cache => {
        controller.signal.throwIfAborted();
        await reservation.complete(cache.video.frameCount * (cache.video.width * cache.video.height * 3 + 8));
        controller.signal.throwIfAborted();
        ready(cache);
        if (!session) throw new Error('No video frame was published');
        session.cache = cache;
        session.complete = true;
        notify();
      }).catch(error => {
        if (!session) first.reject(error);
        else {
          session.error = error instanceof Error ? error.message : String(error);
          session.complete = true;
          notify();
        }
      }).finally(async () => {
        decoder?.close();
        if (scratch) await rm(scratch, { recursive: true, force: true }).catch(console.error);
      });
      return await first.promise;
    } finally {
      opening.delete(owner);
      release?.();
      if (temporary) await rm(temporary, { recursive: true, force: true });
    }
  }
  async function waitVideo(owner: number, id: string) {
    const session = get(owner, id);
    await session.completion;
    get(owner, id);
    if (session.error) throw new Error(session.error);
    return info(session);
  }
  registerCompatibilitySessions(openVideo, waitVideo, close);
  handleVideoRequest(videoIpc.open, ({ sender }, source) => openVideo(sender, source));
  ipcMain.on(videoIpc.cancel, ({ sender }) => opening.get(sender.id)?.abort());
  ipcMain.on(videoIpc.close, ({ sender }, id: string) => close(sender.id, id));
  handleVideoRequest(videoIpc.wait, ({ sender }, id: string) => waitVideo(sender.id, id));
  handleVideoRequest(videoIpc.info, ({ sender }, id: string) => info(get(sender.id, id)));
  handleVideoRequest(videoIpc.frameTime, async ({ sender }, id: string, index: number) => {
    const session = get(sender.id, id);
    if (!Number.isSafeInteger(index) || index < 0 || index >= session.cache.video.frameCount) throw new Error('Invalid frame index');
    if (index === 0) return 0;
    const cacheFile = session.cache.file;
    await using file = await open(cacheFile + '.pts', 'r').catch(async error => {
      if (error.code !== 'ENOENT' || (cacheFile === session.cache.file && session.complete)) throw error;
      await session.completion;
      if (session.error) throw new Error(session.error);
      return open(session.cache.file + '.pts', 'r');
    });
    const first = Buffer.alloc(8);
    const current = Buffer.alloc(8);
    await Promise.all([readCachedFrame(file, first, 0), readCachedFrame(file, current, index)]);
    session.controller.signal.throwIfAborted();
    return (current.readDoubleLE() - first.readDoubleLE()) / 1000;
  });
  return get;
}
