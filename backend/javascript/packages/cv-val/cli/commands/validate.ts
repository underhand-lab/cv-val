import { readAnalysisFile } from '../adapters/analysis-file';
import { CliException } from '../schema/errors';
import { success } from '../schema/output';
import { CliOptions, CliWarning } from '../schema/types';
import { requireInput, summarize } from './common';

const MAX_JSON_SIZE = 128 * 1024 * 1024;

function validatePayloadShape(type: string, payload: Record<string, unknown>, warnings: CliWarning[]) {
  if (type === 'pose' && !Array.isArray(payload.landmarks3d)) {
    throw new CliException('INVALID_ANALYSIS_PAYLOAD', 'Pose payload must include landmarks3d array');
  }
  if (type === 'ball' && !Array.isArray(payload.ballList)) {
    throw new CliException('INVALID_ANALYSIS_PAYLOAD', 'Ball payload must include ballList array');
  }
  if (type === 'bat' && !Array.isArray(payload.batList)) {
    throw new CliException('INVALID_ANALYSIS_PAYLOAD', 'Bat payload must include batList array');
  }
  if (type === 'unified' && !Array.isArray(payload.analyses)) {
    throw new CliException('INVALID_ANALYSIS_PAYLOAD', 'Unified payload must include analyses array');
  }
  if (!payload.metadata && !payload.videoMetadata) {
    warnings.push({ code: 'METADATA_MISSING', message: 'Payload does not include metadata.' });
  }
}

export async function validateCommand(options: CliOptions, startedAt: number) {
  const input = requireInput(options);
  const data = await readAnalysisFile(input, options.cwd);
  const warnings = [...data.warnings];
  if (data.jsonSize > MAX_JSON_SIZE) {
    throw new CliException('PAYLOAD_TOO_LARGE', 'JSON payload exceeds supported size', {
      jsonSize: data.jsonSize,
      maxJsonSize: MAX_JSON_SIZE,
    });
  }
  validatePayloadShape(data.type, data.payload, warnings);

  return success('validate', Date.now() - startedAt, {
    input,
    summary: { valid: true, ...summarize(data) },
    warnings,
  });
}
