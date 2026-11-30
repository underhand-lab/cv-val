import { analyzeWasm } from '../wasm/analyze';
import path from 'node:path';
import { analyzeLegacy } from '../native/analyze';
import { ModelResolver } from '../adapters/model-resolver';
import type { ModelStore } from '../../../../electron/models/store';
import { CliException } from '../schema/errors';
import type { CliOptions } from '../schema/types';

interface AnalysisContext {
  store?: ModelStore;
  wasmWorker?: URL;
  signal?: AbortSignal;
  progress?: (current: number) => void;
}

export async function runAnalysis(
  inputPath: string, type: NonNullable<CliOptions['type']>, options: Pick<CliOptions, 'cwd' | 'modelRoot' | 'model' | 'frames'>, context: AnalysisContext,
) {
  const id = options.model ?? (type === 'pose' ? 'mediapipe-pose-lite' : `yolo11n-${type}`);
  const resolver = new ModelResolver(options);
  let adapter = { id: type === 'pose' ? 'mediapipe-pose' : `tfjs-yolo-${type}`, apiVersion: 1 };
  const store = context.store;
  const lease = await store?.acquire(id, process.pid);
  let entrypoint: string;
  if (lease) {
    if (lease.model.resultType !== type) {
      await store!.release(lease.token, process.pid);
      throw new CliException('UNSUPPORTED_MODEL', `Model ${id} does not produce ${type} results`);
    }
    if (lease.model.wasm) {
      try {
        if (!context.wasmWorker) throw new CliException('UNSUPPORTED_MODEL', 'Run this Wasm model using the CLI');
        return await analyzeWasm(inputPath, lease.model.wasm, path => {
          const file = store!.asset(lease.token, path);
          if (!file) throw new CliException('MODEL_ASSET_MISSING', `Missing installed asset: ${path}`);
          return file;
        }, context.wasmWorker, options.frames, context.signal, context.progress);
      } finally {
        await store!.release(lease.token, process.pid);
      }
    }
    adapter = lease.model.adapter;
    entrypoint = store!.asset(lease.token, lease.model.entrypoint)!;
  } else {
    const pose = /^mediapipe-pose-(lite|full|heavy)$/.exec(id);
    const yolo = /^yolo11([xlmns])-(ball|bat)$/.exec(id);
    if (type === 'pose' && pose) {
      entrypoint = (await resolver.resolve(`mediapipe/pose_landmarker_${pose[1]}.task`)).path;
    } else if (yolo && yolo[2] === type) {
      const variant = type === 'bat' ? '-seg' : '';
      entrypoint = path.join((await resolver.resolve(`yolo11/yolo11${yolo[1]}${variant}_web_model`)).path, 'model.json');
    } else {
      throw new CliException('MODEL_NOT_FOUND', `Model not found: ${id}`);
    }
  }

  try {
    return await analyzeLegacy(inputPath, id, adapter.id, entrypoint, options.frames, context.signal, context.progress);
  } finally {
    if (lease) await store!.release(lease.token, process.pid);
  }
}
