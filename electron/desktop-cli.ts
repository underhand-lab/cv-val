import { fork } from 'node:child_process';
import path from 'node:path';
import type { DesktopRequest, DesktopResponse } from '../@packages/cv-val/cli/desktop-contract';
import type { ModelTransfer } from '../@shared/models/contract';

export class DesktopCli {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly root: string,
    private readonly entry = path.join(import.meta.dirname, '../desktop-cli/desktop-worker.mjs'),
  ) {}

  sequence<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work);
    this.queue = next.catch(() => {});
    return next;
  }

  run<T>(request: DesktopRequest, transfer?: ModelTransfer, onProgress?: (current: number) => void): Promise<T> {
    const signal = transfer?.signal;
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      const child = fork(this.entry, [], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', CV_VAL_MODEL_STORE: this.root },
        serialization: 'advanced',
        stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
        execArgv: [],
      });
      let stderr = '';
      let terminal: Extract<DesktopResponse, { kind: 'result' | 'error' }> | undefined;
      let failure: Error | undefined;
      let killTimer: ReturnType<typeof setTimeout> | undefined;
      child.stderr?.on('data', chunk => { stderr = (stderr + String(chunk)).slice(-4096); });
      child.on('message', (response: DesktopResponse) => {
        if (response.kind === 'transfer') transfer?.onProgress?.(response.progress);
        else if (response.kind === 'progress') onProgress?.(response.current);
        else terminal = response;
      });
      child.on('error', error => { failure = error; });
      const cancel = () => {
        if (child.connected) child.send({ op: 'cancel' }, () => {});
        killTimer = setTimeout(() => child.kill(), 10_000);
      };
      signal?.addEventListener('abort', cancel, { once: true });
      child.once('close', code => {
        clearTimeout(killTimer);
        signal?.removeEventListener('abort', cancel);
        if (terminal?.kind === 'result' && code === 0) resolve(terminal.value as T);
        else if (signal?.aborted) reject(new Error('Processing cancelled'));
        else reject(failure ?? new Error(terminal?.kind === 'error' ? terminal.message : stderr.trim() || `Desktop CLI exited (${code})`));
      });
      child.send(request, error => { if (error) failure = error; });
      if (signal?.aborted) cancel();
    });
  }
}
