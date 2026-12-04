import { analyzePipeline, writePipelineResult } from '../pipeline/analyze';
import { openNativePipeline } from '../pipeline/model';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { existingCliModelStore } from '../adapters/model-store';
import { ModelResolver } from '../adapters/model-resolver';
import { CliException } from '../schema/errors';
import { success } from '../schema/output';
import type { CliOptions } from '../schema/types';
import { requireInput } from './common';
import { CliLogger, CliProgressReporter } from '../adapters/logging';

export async function analyzeCommand(options: CliOptions, startedAt: number) {
  const input = requireInput(options);
  const type = options.type;
  if (!type && !options.model) throw new CliException('MISSING_ANALYSIS_TYPE', '--type is required when no model is specified', undefined, 2);
  if (options.mock) throw new CliException('MOCK_UNSUPPORTED', 'Mock analysis is no longer supported', undefined, 2);
  const inputPath = path.resolve(options.cwd, input);
  try { await access(inputPath); } catch { throw new CliException('INPUT_NOT_FOUND', `Input video not found: ${inputPath}`); }

  const controller = new AbortController();
  const cancel = () => controller.abort(new CliException('ANALYSIS_CANCELLED', 'Analysis cancelled'));
  const id = options.model ?? (type === 'pose' ? 'mediapipe-pose-lite' : `yolo11n-${type}`);
  const { manifest, assets, release } = await openNativePipeline(id, new ModelResolver(options), existingCliModelStore());
  const logger = new CliLogger(options.quiet, options.verbose);
  const progress = new CliProgressReporter(logger, options.quiet);
  process.once('SIGINT', cancel);
  try {
    if (type && !Object.hasOwn(manifest.targets, type)) {
      throw new CliException('UNSUPPORTED_MODEL', `Model does not declare target: ${type}`);
    }
    logger.info('Model processing started: WebAssembly CPU (ONNX Runtime Web WASM backend)');
    const result = await analyzePipeline(inputPath, manifest, assets,
      new URL('./pipeline-worker.mjs', import.meta.url), options.frames, controller.signal, undefined,
      (current, total) => progress.meter(current, total, `Model WASM CPU · Video CPU/software decode · frames`));
    const output = await writePipelineResult(result, options.output ?? `${input.replace(/\.[^/.]+$/, '')}.pipeline.json`, options.cwd, controller.signal);
    return success('analyze', Date.now() - startedAt, { input, outputs: [output],
      summary: { model: manifest.id, targets: Object.keys(manifest.targets), frameCount: result.frames.length } });
  } finally {
    process.removeListener('SIGINT', cancel);
    await release();
  }
}
