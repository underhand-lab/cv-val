import { runAnalysis } from './commands/analysis-service';
import { cliModelStore, installModelPackage } from './adapters/model-store';
import { downloadModel, modelCatalog } from '../../../electron/models/catalog-download';
import type { DesktopRequest, DesktopResponse } from './desktop-contract';

const controller = new AbortController();
let started = false;

function send(message: DesktopResponse) {
  process.send?.(message);
}

async function execute(request: DesktopRequest) {
  const store = cliModelStore();
  const signal = controller.signal;
  const transfer = { signal, onProgress: progress => send({ kind: 'transfer', progress }) } satisfies
    import('@shared/models/contract').ModelTransfer;
  switch (request.op) {
    case 'list': return store.list();
    case 'install': return installModelPackage(store, request.source, request.kind, transfer);
    case 'remove': return store.remove(request.id);
    case 'download': {
      const catalog = await modelCatalog(process.env.CVVAL_MODEL_CATALOG_URL, signal);
      const entry = catalog.find(model => model.id === request.id && model.version === request.version);
      if (!entry) throw new Error('Model is unavailable in the configured catalog');
      return downloadModel(store, entry, transfer);
    }
    case 'analyze':
      return runAnalysis(request.input, request.type, { cwd: process.cwd(), model: request.model, modelRoot: request.modelRoot }, {
        store, signal, wasmWorker: new URL('./wasm-worker.mjs', import.meta.url),
        progress: current => send({ kind: 'progress', current }),
      });
  }
}

if (!process.send) throw new Error('Desktop CLI requires an IPC channel');
process.once('disconnect', () => controller.abort());
process.on('message', (request: DesktopRequest | { op: 'cancel' }) => {
  if (request.op === 'cancel') {
    controller.abort(new Error('Processing cancelled'));
    return;
  }
  if (started) return;
  started = true;
  void execute(request).then(
    value => send({ kind: 'result', value }),
    error => send({ kind: 'error', message: error instanceof Error ? error.message : String(error) }),
  ).finally(() => { if (process.connected) process.disconnect?.(); });
});
