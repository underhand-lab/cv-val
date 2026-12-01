import type { WasmFrame } from './instance';
import type { VerifiedWasmPackage } from './package';
import type { Request, Response } from './worker-protocol';

export interface WasmWorker {
  send(request: Request): void;
  receive(onMessage: (response: Response) => void, onError: (error: Error) => void): void;
  terminate(): void;
}

export async function runWasmModel(
  model: VerifiedWasmPackage,
  createWorker: () => WasmWorker,
  { signal, timeoutMs = 30_000 }: { signal?: AbortSignal; timeoutMs?: number } = {},
) {
  signal?.throwIfAborted();
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2 ** 31 - 1) throw new Error('Invalid Wasm timeout');
  const worker = createWorker();
  let pending: { resolve(value: unknown): void; reject(error: unknown): void; timer: ReturnType<typeof setTimeout> } | undefined;
  let closed = false;

  function stop(error: unknown) {
    if (closed) return;
    closed = true;
    signal?.removeEventListener('abort', abort);
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
      pending = undefined;
    }
    worker.terminate();
  }
  function abort() { stop(signal!.reason); }

  worker.receive(response => {
    if (!pending) return;
    if (!response.ok) {
      stop(new Error(response.error));
      return;
    }
    const { resolve, timer } = pending;
    pending = undefined;
    clearTimeout(timer);
    resolve(response.value);
  }, stop);
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();

  function request(message: Request) {
    if (closed) return Promise.reject(new Error('Wasm worker has closed'));
    if (pending) return Promise.reject(new Error('Wasm worker already has an active request'));
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => stop(new Error('Wasm operation timed out')), timeoutMs);
      pending = { resolve, reject, timer };
      try { worker.send(message); } catch (error) { stop(error); }
    });
  }

  await request({ op: 'init', model });
  return {
    get closed() { return closed; },
    abort: (reason: unknown) => stop(reason),
    begin: () => request({ op: 'begin' }),
    memoryBytes: async () => Number(await request({ op: 'memory' })),
    process: (frame: WasmFrame) => request({ op: 'process', frame }),
    async dispose() {
      if (closed) return;
      try {
        if (!pending) await request({ op: 'dispose' });
      } finally {
        stop(new Error('Wasm worker disposed'));
      }
    },
  };
}
