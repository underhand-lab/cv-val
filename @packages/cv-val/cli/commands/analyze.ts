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
  if (!type) throw new CliException('MISSING_ANALYSIS_TYPE', '--type is required for analyze', undefined, 2);
  if (options.mock) throw new CliException('MOCK_UNSUPPORTED', 'Mock analysis is no longer supported', undefined, 2);
  const inputPath = path.resolve(options.cwd, input);
  try { await access(inputPath); } catch { throw new CliException('INPUT_NOT_FOUND', `Input video not found: ${inputPath}`); }

  const { id, metadata, results } = await runAnalysis(inputPath, type, options, {
    store: existingCliModelStore(), wasmWorker: new URL('./wasm-worker.mjs', import.meta.url),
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
