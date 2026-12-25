import { handleVideoRequest, sendVideoEvent } from './video-ipc-main';
import { videoIpc } from './video-ipc';
import { registerCompatibilitySessions } from './compat-sessions';
import { app, ipcMain, session as electronSession, type Session as ElectronSession, type WebContents } from 'electron';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { registerFrameProtocol, type FrameOwner } from './frame-protocol';
import { fitsFrameCache, isCacheLimitError, saveVideo } from './save-video';
import { SessionFrames } from './session-frames';
import type { DesktopCli } from './desktop-cli';
import type { FrameService } from './frame-service';
import type { NativeAnalysis } from './native-analysis';

interface Session extends FrameOwner {
  id: string;
  token: string;
  /** Path of the original video. */
  input: string;
  completion: Promise<void>;
}

export interface NativeVideo {
  createDecoder: () => NativeAnalysis;
  openFrames: (input: string, signal: AbortSignal) => Promise<FrameService>;
}

export function registerVideoSessions(cli: DesktopCli, native?: NativeVideo) {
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
  function info({ id, token, frames }: Session) {
    return { id, frameToken: token, ...frames.video, savedFrames: frames.saved, complete: frames.complete, error: frames.error };
  }

  function registerProtocol(partition: ElectronSession) {
    if (partitions.has(partition)) return;
    partitions.add(partition);
    registerFrameProtocol(partition, token => tokens.get(token));
  }

  registerProtocol(electronSession.defaultSession);
  app.on('session-created', registerProtocol);

  async function openVideo(sender: WebContents, source: string | Uint8Array) {
    if (typeof source === 'string' ? !path.isAbsolute(source) : !(source instanceof Uint8Array)) throw new Error('Invalid video source');
    const owner = sender.id;
    if (opening.has(owner)) throw new Error('Video is already opening');
    const controller = new AbortController();
    const { signal } = controller;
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
    try {
      if (typeof source !== 'string') temporary = await mkdtemp(path.join(tmpdir(), 'cvval-video-'));
      const input = typeof source === 'string' ? source : path.join(temporary!, 'video');
      if (typeof source !== 'string') await writeFile(input, source, { signal });
      signal.throwIfAborted();

      const frames = new SessionFrames();
      const first = Promise.withResolvers<ReturnType<typeof info>>();
      let session: Session | undefined;
      const publish = () => {
        if (signal.aborted || session) return;
        session = { id: randomUUID(), token: randomUUID(), input, partition, frames, completion, controller, requests: new Map() };
        sessions.set(owner, session);
        tokens.set(session.token, session);
        first.resolve(info(session));
      };
      const notify = () => {
        if (session && !sender.isDestroyed() && sessions.get(owner) === session) sendVideoEvent(sender, videoIpc.update, info(session));
      };
      // The saved frames alone are enough, so a video the service cannot index still opens.
      const service = native?.openFrames(input, signal).then(opened => {
        frames.attach(opened);
        publish();
        notify();
        return opened;
      }).catch(() => undefined);
      const save = async () => {
        const opened = await service;
        if (opened && !fitsFrameCache(opened.video)) return frames.skipSaving();
        frames.finish(await saveVideo(cli, native?.createDecoder(), input, signal,
          count => { frames.progress(count); notify(); },
          cache => { frames.publish(cache); publish(); }));
      };
      const completion = save().then(() => {
        publish();
        notify();
      }).catch(async error => {
        if (isCacheLimitError(error) && await service) frames.skipSaving();
        else frames.fail(error);
        if (!session) await service;
        if (!session) first.reject(error);
        else notify();
      });
      const scratch = temporary;
      temporary = undefined;
      if (scratch) void completion.then(async () => {
        await (await service)?.exited;
        if (frames.unsaved) {
          // An analysis reads the original video, so it has to end first.
          if (!signal.aborted) await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
          await cli.sequence(async () => {});
        }
        await rm(scratch, { recursive: true, force: true });
      }).catch(console.error);
      return await first.promise;
    } catch (error) {
      controller.abort(error);
      throw error;
    } finally {
      opening.delete(owner);
      if (temporary) await rm(temporary, { recursive: true, force: true });
    }
  }
  async function waitVideo(owner: number, id: string) {
    const session = get(owner, id);
    await session.completion;
    get(owner, id);
    if (session.frames.error) throw new Error(session.frames.error);
    return info(session);
  }
  registerCompatibilitySessions(openVideo, waitVideo, close);
  handleVideoRequest(videoIpc.open, ({ sender }, source) => openVideo(sender, source));
  ipcMain.on(videoIpc.cancel, ({ sender }) => opening.get(sender.id)?.abort());
  ipcMain.on(videoIpc.close, ({ sender }, id: string) => close(sender.id, id));
  ipcMain.on(videoIpc.cancelFrame, ({ sender }, id: string, request: string) => {
    const session = sessions.get(sender.id);
    if (session?.id === id) session.requests.get(request)?.abort();
  });
  handleVideoRequest(videoIpc.wait, ({ sender }, id: string) => waitVideo(sender.id, id));
  handleVideoRequest(videoIpc.info, ({ sender }, id: string) => info(get(sender.id, id)));
  handleVideoRequest(videoIpc.frameTime, async ({ sender }, id: string, index: number) => {
    const { frames, controller } = get(sender.id, id);
    if (!Number.isSafeInteger(index) || index < 0 || index >= frames.video.frameCount) throw new Error('Invalid frame index');
    const seconds = await frames.time(index, controller.signal);
    controller.signal.throwIfAborted();
    return seconds;
  });
  return get;
}
