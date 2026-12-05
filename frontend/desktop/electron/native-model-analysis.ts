import path from 'node:path';
import type { FrameCache } from '../../../backend/javascript/packages/cv-val/cli/native/frame-cache';
import type { ModelResolver } from '../../../backend/javascript/packages/cv-val/cli/adapters/model-resolver';
import type { ModelStore } from '../../../backend/javascript/models/node/store';
import type { NativeAnalysis } from './native-analysis';

export async function analyzeNativeModel(client: NativeAnalysis, store: ModelStore, resolver: ModelResolver,
  id: string, cache: FrameCache, signal?: AbortSignal, progress?: (current: number) => void) {
  signal?.throwIfAborted();
  const lease = await store.acquire(id, process.pid);
  if (lease) {
    try {
      signal?.throwIfAborted();
      const manifest = lease.model.pipeline;
      if (!manifest) throw new Error('Only v3 model packages are supported');
      const file = manifest.files[0]?.path;
      const absolute = file && store.asset(lease.token, file);
      if (!absolute) throw new Error('Installed model asset is unavailable');
      let root = absolute;
      for (const _component of file.split('/')) root = path.dirname(root);
      return await client.run(root, cache, signal, progress, manifest);
    } finally {
      await store.release(lease.token, process.pid);
    }
  }
  const bundled = await resolver.open(id);
  signal?.throwIfAborted();
  if (!bundled) throw new Error(`v3 model not found: ${id}`);
  return client.run(bundled.directory, cache, signal, progress);
}
