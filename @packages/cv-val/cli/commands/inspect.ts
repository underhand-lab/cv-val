import { readAnalysisFile } from '../adapters/analysis-file';
import { success } from '../schema/output';
import { CliOptions } from '../schema/types';
import { requireInput, summarize } from './common';

export async function inspectCommand(options: CliOptions, startedAt: number) {
  const input = requireInput(options);
  const data = await readAnalysisFile(input, options.cwd);
  return success('inspect', Date.now() - startedAt, {
    input,
    summary: summarize(data),
    warnings: data.warnings,
  });
}
