import { analyzePipeline, writePipelineResult } from '../pipeline/analyze';
import { runAnalysis } from './analysis-service';
import { access } from 'node:fs/promises';
import path from 'node:path';
import type { EngineResults } from '@apps/models/engine-contract';
import { defaultAnalysisOutput, writeSingleAnalysisFile } from '../adapters/analysis-writer';
import { existingCliModelStore } from '../adapters/model-store';
import { CliException } from '../schema/errors';
import { success } from '../schema/output';
import { CliOptions } from '../schema/types';
import { requireInput } from './common';

export async function analyzeCommand(options: CliOptions, startedAt: number) {
  const input = requireInput(options);
  const type = options.type;
  if (!type && !options.model) throw new CliException('MISSING_ANALYSIS_TYPE', '--type is required for analyze', undefined, 2);
  if (options.mock) throw new CliException('MOCK_UNSUPPORTED', 'Mock analysis is no longer supported', undefined, 2);
  const inputPath = path.resolve(options.cwd, input);
  try { await access(inputPath); } catch { throw new CliException('INPUT_NOT_FOUND', `Input video not found: ${inputPath}`); }

  const store = existingCliModelStore();
  if (store && options.model) {
    const lease = await store.acquire(options.model, process.pid);
    if (lease) {
      try {
        const manifest = lease.model.pipeline;
        if (manifest) {
          if (type && !Object.hasOwn(manifest.targets, type)) {
            throw new CliException('UNSUPPORTED_MODEL', `Model does not declare target: ${type}`);
          }
          const controller = new AbortController();
          const cancel = () => controller.abort(new CliException('ANALYSIS_CANCELLED', 'Analysis cancelled'));
          process.once('SIGINT', cancel);
          try {
            const assets = Object.fromEntries(manifest.files.map(file => [file.path, store.asset(lease.token, file.path)]));
            const result = await analyzePipeline(inputPath, manifest, assets as Record<string, string>,
              new URL('./pipeline-worker.mjs', import.meta.url), options.frames, controller.signal);
            const output = await writePipelineResult(result, options.output ?? `${input.replace(/\.[^/.]+$/, '')}.pipeline.json`, options.cwd, controller.signal);
            return success('analyze', Date.now() - startedAt, { input, outputs: [output],
              summary: { model: manifest.id, targets: Object.keys(manifest.targets), frameCount: result.frames.length } });
          } finally { process.removeListener('SIGINT', cancel); }
        }
      } finally { await store.release(lease.token, process.pid); }
    }
  }
  if (!type) throw new CliException('MISSING_ANALYSIS_TYPE', '--type is required for legacy analyze', undefined, 2);
  const { id, metadata, results } = await runAnalysis(inputPath, type, options, {
    store, wasmWorker: new URL('./wasm-worker.mjs', import.meta.url),
  });
  const payload = type === 'pose' ? posePayload(results as EngineResults['pose'][]) : {
    [type === 'ball' ? 'ballList' : 'batList']: results.map(candidates => ({
      selectedIdx: Array.isArray(candidates) && candidates.length ? 0 : -1, candidates,
    })),
  };
  const output = await writeSingleAnalysisFile({ metadata: [metadata], ...payload }, options.output ?? defaultAnalysisOutput(input, type), options.cwd);
  return success('analyze', Date.now() - startedAt, { input, outputs: [output], summary: { type, model: id, frameCount: results.length, metadata } });
}

function posePayload(frames: EngineResults['pose'][]) {
  return {
    landmarks3d: frames.map(frame => frame?.landmarks3d ?? null),
    landmarks2d: [frames.map(frame => frame?.landmarks2dList[0] ?? null)],
    visibility: [frames.map(frame => frame?.visibilityScoreList[0] ?? null)],
  };
}
