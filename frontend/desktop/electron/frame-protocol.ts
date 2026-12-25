import type { Session as ElectronSession } from 'electron';
import type { SessionFrames } from './session-frames';

export interface FrameOwner {
  partition: ElectronSession;
  frames: SessionFrames;
  controller: AbortController;
  /** Requests the renderer can still cancel; Electron does not report an aborted fetch. */
  requests: Map<string, AbortController>;
}

export function registerFrameProtocol(partition: ElectronSession, find: (token: string) => FrameOwner | undefined) {
  const headers = { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' };
  const missing = () => new Response(null, { status: 404, headers });
  partition.protocol.handle('cvval-frame', async request => {
    const url = new URL(request.url);
    const match = /^\/([0-9a-f-]+)\/(0|[1-9]\d*)$/.exec(url.pathname);
    const owner = match && find(match[1]);
    if (request.method !== 'GET' || url.host !== 'cache' || !owner || owner.partition !== partition) return missing();
    const index = Number(match[2]);
    if (!Number.isSafeInteger(index) || index >= owner.frames.video.frameCount) return missing();
    const id = url.searchParams.get('request');
    const controller = new AbortController();
    if (id) owner.requests.set(id, controller);
    try {
      const signal = AbortSignal.any([owner.controller.signal, controller.signal]);
      const pixels = await owner.frames.read(index, signal);
      signal.throwIfAborted();
      return new Response(pixels as Uint8Array<ArrayBuffer>, { headers: { ...headers, 'Content-Type': 'application/octet-stream' } });
    } catch {
      return missing();
    } finally {
      if (id) owner.requests.delete(id);
    }
  });
}
