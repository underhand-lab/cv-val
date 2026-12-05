import { ensureFrameDirectory } from './native/frame-directory';
import { openFrameDirectory } from './native/frame-manifest';
import path from 'node:path';
import { createFrameCache, publishCacheEnd } from './native/frame-cache';
import { analyzePipeline } from './pipeline/analyze';
import { openNativePipeline } from './pipeline/model';
import { ModelResolver } from './adapters/model-resolver';
import { cliModelStore, installModelPackage } from './adapters/model-store';
import { downloadModel, modelCatalog } from '../../../../../frontend/desktop/electron/models/catalog-download';
import type { DesktopRequest, DesktopResponse } from './desktop-contract';

const persistent = process.argv.includes("--persistent");
let controller: AbortController | undefined;

function send(message: DesktopResponse) {
  process.send?.(message);
}

async function execute(request: DesktopRequest, signal: AbortSignal) {
  const store = cliModelStore(process.env.CV_VAL_BUNDLED_MODEL_ROOT);
  const transfer = { signal, onProgress: progress => send({ kind: 'transfer', progress }) } satisfies
    import('../../../models/shared/contract').ModelTransfer;
  switch (request.op) {
    case 'save-video': return ensureFrameDirectory(request.input, request.cachePath, signal, {
      maxBytes: request.maxBytes, hash: request.sourceSha256, ready: cache => send({ kind: 'video-ready', cache }),
      progress: current => send({ kind: 'progress', current }),
    });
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
    case 'analyze': {
      if (request.type !== 'pipeline') throw new Error('Only v3 model packages are supported');
      const resolver = new ModelResolver({ cwd: process.cwd(), modelRoot: request.modelRoot });
      const { manifest, assets, release } = await openNativePipeline(request.model, resolver, store);
      try {
        const pipeline = await analyzePipeline(request.input, manifest, assets, new URL('./pipeline-worker.mjs', import.meta.url),
          undefined, signal, request.cache?.complete
            ? (await openFrameDirectory(path.dirname(request.cache.file), signal)).cache : request.cache,
          current => send({ kind: 'progress', current }));
        return { results: pipeline.frames, pipeline };
      } finally { await release(); }
    }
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

if (!process.send) throw new Error('Desktop CLI requires an IPC channel');
process.once('disconnect', () => controller?.abort());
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
    error => {
      controller = undefined;
      finish({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
    },
  );
});
