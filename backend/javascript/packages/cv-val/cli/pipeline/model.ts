import { join } from 'node:path';
import type { ModelStore } from '../../../../../../frontend/desktop/electron/models/store';
import type { ModelResolver } from '../adapters/model-resolver';
import { CliException } from '../schema/errors';

export async function openNativePipeline(id: string, resolver: ModelResolver, store?: ModelStore) {
  const lease = await store?.acquire(id, process.pid);
  if (lease?.model.pipeline && store) {
    return {
      manifest: lease.model.pipeline,
      assets: Object.fromEntries(lease.model.pipeline.files.map(file => [file.path, store.asset(lease.token, file.path)!])),
      release: () => store.release(lease.token, process.pid),
    };
  }
  if (lease) await store?.release(lease.token, process.pid);
  const bundled = await resolver.open(id);
  if (!bundled) throw new CliException('MODEL_NOT_FOUND', `v3 model not found: ${id}`, { id });
  return {
    manifest: bundled.manifest,
    assets: Object.fromEntries(bundled.manifest.files.map(file => [file.path, join(bundled.directory, file.path)])),
    release: async () => {},
  };
}
