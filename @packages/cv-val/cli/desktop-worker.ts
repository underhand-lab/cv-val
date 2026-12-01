import { WasmSessionCache } from '@shared/models/wasm/cache';
import { ModelCache } from './native/model-cache';
import { createFrameCache, publishCacheEnd } from './native/frame-cache';
import { runAnalysis } from './commands/analysis-service';
import { cliModelStore, installModelPackage } from './adapters/model-store';
import { downloadModel, modelCatalog } from '../../../electron/models/catalog-download';
import type { DesktopRequest, DesktopResponse } from './desktop-contract';

const persistent = process.argv.includes("--persistent");
const models = persistent ? new ModelCache() : undefined;
const wasmSessions = persistent ? new WasmSessionCache() : undefined;
let controller: AbortController | undefined;

function send(message: DesktopResponse) {
  process.send?.(message);
}

async function execute(request: DesktopRequest, signal: AbortSignal) {
  const store = cliModelStore(process.env.CV_VAL_BUNDLED_MODEL_ROOT);
  const transfer = { signal, onProgress: progress => send({ kind: 'transfer', progress }) } satisfies
    import('@shared/models/contract').ModelTransfer;
  switch (request.op) {
    case 'open-video': {
      try {
        const cache = await createFrameCache(request.input, request.cachePath, signal,
          cache => send({ kind: 'video-ready', cache }), current => send({ kind: 'progress', current }));
        await publishCacheEnd(request.cachePath);
        return cache;
      } catch (error) {
        await publishCacheEnd(request.cachePath, error instanceof Error ? error.message : String(error));
        throw error;
      }
    }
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
        store, signal, models, wasmSessions, cache: request.cache, wasmWorker: new URL('./wasm-worker.mjs', import.meta.url),
        progress: current => send({ kind: 'progress', current }),
      });
  }
}

function finish(message: Extract<DesktopResponse, { kind: 'result' | 'error' }>) {
  process.send!(message, error => {
    if (error) {
      console.error('Could not send the desktop CLI response:', error);
      process.exitCode = 1;
    }
    if ((!persistent || error) && process.connected) process.disconnect?.();
  });
}

function clearModels() {
  return Promise.allSettled([models?.clear(), wasmSessions?.clear()]);
}

if (!process.send) throw new Error('Desktop CLI requires an IPC channel');
process.once('disconnect', () => {
  controller?.abort();
  if (!controller) void clearModels();
});
process.on('message', (request: DesktopRequest | { op: 'cancel' }) => {
  if (request.op === 'cancel') {
    controller?.abort(new Error('Processing cancelled'));
    return;
  }
  if (controller) return;
  const job = controller = new AbortController();
  process.channel?.ref();
  void execute(request, job.signal).then(
    value => { controller = undefined; finish({ kind: 'result', value }); },
    async error => {
      try { await clearModels(); }
      finally {
        controller = undefined;
        finish({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
      }
    },
  );
});
