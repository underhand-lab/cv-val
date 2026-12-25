import type { VideoReply } from './video-ipc';
import { handleVideoRequest, sendVideoEvent } from './video-ipc-main';
import { videoIpc } from './video-ipc';
import { registerVideoSessions, type NativeVideo } from './video-sessions';
import { app, ipcMain } from 'electron';
import { openFrameDirectory } from '../../../backend/javascript/packages/cv-val/cli/native/frame-manifest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DesktopCli } from './desktop-cli';
import type { NativeAnalysis } from './native-analysis';
import { publishCacheEnd, type FrameCache } from '../../../backend/javascript/packages/cv-val/cli/native/frame-cache';

export function registerAnalysis(cli: DesktopCli, native?: NativeVideo & { client: NativeAnalysis; modelRoot: string; storeRoot: string; ensurePlugins: () => Promise<unknown>; legacy?: boolean }) {
  const getVideo = registerVideoSessions(cli, native?.legacy ? undefined : native);
  const jobs = new Map<number, AbortController>();
  ipcMain.on(videoIpc.cancelAnalysis, event => jobs.get(event.sender.id)?.abort());
  handleVideoRequest(videoIpc.run, async (event, input, type, model, disabledPlugins: unknown = []) => {
    if (type !== 'pipeline' || typeof model !== 'string') throw new Error('Invalid analysis request');
    if (!Array.isArray(disabledPlugins) || disabledPlugins.length > 50 ||
      disabledPlugins.some(id => typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(id))) {
      throw new Error('Invalid disabled plugin IDs');
    }
    const session = input && typeof input === 'object' && 'sessionId' in input
      ? getVideo(event.sender.id, input.sessionId) : undefined;
    if (!session && typeof input !== 'string' && !(input instanceof Uint8Array)) throw new Error('Invalid video input');
    const sender = event.sender;
    if (jobs.has(sender.id)) throw new Error('Analysis is already running');
    const controller = new AbortController();
    const cancel = () => controller.abort();
    jobs.set(sender.id, controller);
    sender.once('destroyed', cancel);
    session?.controller.signal.addEventListener('abort', cancel, { once: true });
    let temporary: string | undefined;
    try {
      let cache: FrameCache | undefined;
      if (session) {
        const signal = controller.signal;
        await new Promise<void>((resolve, reject) => {
          const abort = () => reject(new Error('Processing cancelled'));
          signal.addEventListener('abort', abort, { once: true });
          if (signal.aborted || session.controller.signal.aborted) abort();
          void session.completion.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
        });
        getVideo(sender.id, session.id);
        const saved = session.frames.unsaved ? undefined : session.frames.savedCache;
        cache = saved && native?.legacy ? (await openFrameDirectory(path.dirname(saved.file), signal)).cache : saved;
      }
      let inputPath: string;
      if (session) {
        inputPath = cache?.file ?? session.input;
      } else if (typeof input === 'string') {
        if (!path.isAbsolute(input)) throw new Error('Expected an absolute video path');
        inputPath = input;
      } else if (input instanceof Uint8Array) {
        temporary = await mkdtemp(path.join(tmpdir(), 'cv-val-video-'));
        inputPath = path.join(temporary, 'video');
        await writeFile(inputPath, input);
      } else throw new Error('Invalid video input');
      const modelRoot = app.isPackaged
        ? path.join(process.resourcesPath, 'app.asar.unpacked/out/renderer/external/models')
        : path.join(app.getAppPath(), 'public/external/models');
      const progress = (current: number) => { if (!sender.isDestroyed()) sendVideoEvent(sender, videoIpc.progress, current); };
      if (native) {
        if (!cache && !session) {
          temporary ??= await mkdtemp(path.join(tmpdir(), 'cv-val-video-'));
          const decoder = native.createDecoder();
          try { cache = await decoder.request<FrameCache>({ op: 'open-video', input: inputPath, cachePath: path.join(temporary, 'frames.rgb') }, controller.signal); }
          finally { decoder.close(); }
        }
        const source = cache;
        return await cli.sequence(async () => {
          controller.signal.throwIfAborted();
          await native.ensurePlugins();
          const marker = native.legacy && source?.complete ? source.file + '.end' : undefined;
          if (marker) await publishCacheEnd(source!.file);
          try {
            return await native.client.request({ op: 'analyze-cache', model, modelRoot: native.modelRoot,
              storeRoot: native.storeRoot, disabledPlugins, sessionId: session?.id,
              ...(source ? { cache: source } : { input: inputPath, frameCount: session!.frames.video.frameCount }) }, controller.signal, progress, undefined,
              (id, state) => { if (!sender.isDestroyed()) sendVideoEvent(sender, videoIpc.pluginStatus, { id, state }); });
          } finally {
            if (marker) await rm(marker, { force: true });
          }
        });
      }
      const result = await cli.sequence(() => cli.run<VideoReply<typeof videoIpc.run>>(
        { op: 'analyze', input: inputPath, type, model, modelRoot, cache }, { signal: controller.signal }, progress,
      ));
      return { ...result, sessionId: session?.id };
    } finally {
      jobs.delete(sender.id);
      sender.removeListener('destroyed', cancel);
      session?.controller.signal.removeEventListener('abort', cancel);
      if (temporary) await rm(temporary, { recursive: true, force: true });
    }
  });
}
