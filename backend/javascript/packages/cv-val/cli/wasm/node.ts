import { Worker } from 'node:worker_threads';
import type { WasmWorker } from '../../../../models/shared/wasm/runner';

export function createNodeWasmWorker(entry: URL): WasmWorker {
  const worker = new Worker(entry);
  return {
    send: request => worker.postMessage(request),
    receive(onMessage, onError) {
      worker.on('message', onMessage);
      worker.on('error', onError);
      worker.on('messageerror', onError);
      worker.on('exit', code => onError(new Error(`Wasm worker exited (${code})`)));
    },
    terminate: () => { void worker.terminate(); },
  };
}
