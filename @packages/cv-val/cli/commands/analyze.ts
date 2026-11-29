import { access } from 'node:fs/promises';
import path from 'node:path';
import { CoreAnalysisRunner } from '@cv-val/core/analysis/core-analysis-runner.js';
import { DetectorFactory } from '@cv-val/core/analysis/detector-factory.js';
import { MockFrameSourceAdapter } from '@cv-val/core/analysis/frame-source.js';
import { defaultAnalysisOutput, writeSingleAnalysisFile } from '../adapters/analysis-writer';
import { ModelResolver } from '../adapters/model-resolver';
import { CliException } from '../schema/errors';
import { success } from '../schema/output';
import { CliOptions } from '../schema/types';
import { requireInput } from './common';

async function requireReadableInput(input: string, cwd: string): Promise<void> {
  const resolved = path.resolve(cwd, input);
  try {
    await access(resolved);
  } catch (error) {
    throw new CliException('INPUT_NOT_FOUND', `Input video not found: ${resolved}`, { input, error });
  }
}

export async function analyzeCommand(options: CliOptions, startedAt: number) {
  const input = requireInput(options);
  const type = options.type;
  if (!type) throw new CliException('MISSING_ANALYSIS_TYPE', '--type is required for analyze', undefined, 2);
  await requireReadableInput(input, options.cwd);

  const mode = 'mock';
  if (!options.mock) {
    const resolver = new ModelResolver(options);
    await resolver.list();
  }

  const frameSource = new MockFrameSourceAdapter(options.frames ?? 3);
  const detector = new DetectorFactory().create(type, mode);
  const result = await new CoreAnalysisRunner(frameSource, detector, type).run();
  const output = await writeSingleAnalysisFile(
    result.payload,
    options.output ?? defaultAnalysisOutput(input, type),
    options.cwd,
  );

  return success('analyze', Date.now() - startedAt, {
    input,
    outputs: [output],
    summary: {
      type,
      frameSource: 'mock',
      detector: 'mock',
      frameCount: result.frameCount,
      metadata: result.metadata,
    },
  });
}
