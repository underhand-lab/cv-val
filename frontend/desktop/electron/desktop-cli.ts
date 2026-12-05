import type { FrameCache } from '../../../backend/javascript/packages/cv-val/cli/native/frame-cache';
import { fork, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import type { DesktopRequest, DesktopResponse } from '../../../backend/javascript/packages/cv-val/cli/desktop-contract';
import type { ModelTransfer } from '../../../backend/javascript/models/shared/contract';

export class DesktopCli {
  private analysisWorker?: ChildProcess;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly root: string,
    private readonly entry = path.join(import.meta.dirname, '../desktop-cli/desktop-worker.mjs'),
    private readonly bundledRoot?: string,
  ) {}

  sequence<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work);
    this.queue = next.catch(() => {});
    return next;
  }

  discardAnalysisWorker() {
    const previous = this.analysisWorker;
    this.analysisWorker = undefined;
    if (previous?.connected) previous.disconnect();
  }

  private start(persistent = false) {
    return fork(this.entry, persistent ? ['--persistent'] : [], {
      env: {
        ...process.env, ELECTRON_RUN_AS_NODE: '1', CV_VAL_MODEL_STORE: this.root,
        CV_VAL_BUNDLED_MODEL_ROOT: this.bundledRoot,
      },
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      execArgv: [],
    });
  }

  private runAnalysis<T>(request: DesktopRequest, signal?: AbortSignal, onProgress?: (current: number) => void): Promise<T> {
    const child = this.analysisWorker?.connected ? this.analysisWorker : this.start(true);
    this.analysisWorker = child;
    return new Promise((resolve, reject) => {
      let stderr = '';
      let settled = false;
      let killTimer: ReturnType<typeof setTimeout> | undefined;
      const log = (chunk: Buffer) => { stderr = (stderr + String(chunk)).slice(-4096); };
      const cleanup = () => {
        settled = true;
        clearTimeout(killTimer);
        child.off('message', receive);
        child.off('close', closed);
        child.off('error', failed);
        child.stderr?.off('data', log);
        signal?.removeEventListener('abort', cancel);
      };
      const failed = (error: Error) => {
        if (settled) return;
        cleanup();
        if (this.analysisWorker === child) this.discardAnalysisWorker();
        reject(signal?.aborted ? new Error('Processing cancelled') : error);
      };
      const closed = (code: number | null) => failed(new Error(stderr.trim() || 'Analysis worker exited (' + code + ')'));
      const receive = (response: DesktopResponse) => {
        if (response.kind === 'progress') onProgress?.(response.current);
        if (response.kind === 'error') failed(new Error(response.message));
        if (response.kind === 'result') {
          cleanup();
          if (signal?.aborted) {
            if (this.analysisWorker === child) this.discardAnalysisWorker();
            reject(new Error('Processing cancelled'));
          } else resolve(response.value as T);
        }
      };
      const cancel = () => {
        if (child.connected) child.send({ op: 'cancel' }, () => {});
        killTimer = setTimeout(() => child.kill(), 10_000);
      };
      child.on('message', receive);
      child.once('close', closed);
      child.once('error', failed);
      child.stderr?.on('data', log);
      signal?.addEventListener('abort', cancel, { once: true });
      child.send(request, error => { if (error) failed(error); });
      if (signal?.aborted) cancel();
    });
  }

  run<T>(request: DesktopRequest, transfer?: ModelTransfer, onProgress?: (current: number) => void, onVideoReady?: (cache: FrameCache) => void): Promise<T> {
    const signal = transfer?.signal;
    signal?.throwIfAborted();
    if (request.op === 'analyze') return this.runAnalysis(request, signal, onProgress);
    return new Promise((resolve, reject) => {
      const child = this.start();
      let stderr = '';
      let terminal: Extract<DesktopResponse, { kind: 'result' | 'error' }> | undefined;
      let failure: Error | undefined;
      let killTimer: ReturnType<typeof setTimeout> | undefined;
      child.stderr?.on('data', chunk => { stderr = (stderr + String(chunk)).slice(-4096); });
      child.on('message', (response: DesktopResponse) => {
        if (response.kind === 'transfer') transfer?.onProgress?.(response.progress);
        else if (response.kind === 'progress') onProgress?.(response.current);
        else if (response.kind === 'video-ready') onVideoReady?.(response.cache);
        else terminal = response;
      });
      child.on('error', error => { failure = error; });
      const cancel = () => {
        if (child.connected) child.send({ op: 'cancel' }, () => {});
        killTimer = setTimeout(() => child.kill(), 10_000);
      };
      signal?.addEventListener('abort', cancel, { once: true });
      child.once('close', (code, exitSignal) => {
        clearTimeout(killTimer);
        signal?.removeEventListener('abort', cancel);
        if (terminal?.kind === 'result' && code === 0) resolve(terminal.value as T);
        else if (signal?.aborted) reject(new Error('Processing cancelled'));
        else {
          const diagnostic = stderr.trim();
          const reason = terminal?.kind === 'error' ? terminal.message :
            `Desktop worker ${request.op} exited before returning a usable result (${exitSignal ?? code})`;
          reject(failure ?? new Error(diagnostic && terminal?.kind !== 'error' ? `${reason}: ${diagnostic}` : reason));
        }
      });
      child.send(request, error => { if (error) failure = error; });
      if (signal?.aborted) cancel();
    });
  }
}
