import InlineWorker from './browser-worker.ts?worker&inline';
import type { WasmWorker } from '../../../../../backend/javascript/models/shared/wasm/runner';

export function createBrowserWasmWorker(inline = false): WasmWorker {
  const worker = inline ? new InlineWorker() : new Worker(new URL('./browser-worker.ts', import.meta.url), { type: 'module' });
  return {
    send: request => worker.postMessage(request),
    receive(onMessage, onError) {
      worker.onmessage = event => onMessage(event.data);
      worker.onerror = event => onError(new Error(event.message || 'Wasm worker failed'));
      worker.onmessageerror = () => onError(new Error('Could not read Wasm worker response'));
    },
    terminate: () => worker.terminate(),
  };
}
