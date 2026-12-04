import { readAnalysisFile } from '../adapters/analysis-file';
import { exportAnalysis } from '../adapters/exporter';
import { success } from '../schema/output';
import { CliOptions } from '../schema/types';
import { requireInput, summarize } from './common';

export async function exportCommand(options: CliOptions, startedAt: number) {
  const input = requireInput(options);
  const data = await readAnalysisFile(input, options.cwd);
  const format = options.format ?? 'json';
  const output = await exportAnalysis(data, input, options.cwd, format, options.output);

  return success('export', Date.now() - startedAt, {
    input,
    outputs: [output],
    summary: { format, ...summarize(data) },
    warnings: data.warnings,
  });
}
