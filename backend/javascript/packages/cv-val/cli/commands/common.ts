import { CliException } from '../schema/errors';
import { CliOptions, ParsedAnalysis } from '../schema/types';

export function requireInput(options: CliOptions): string {
  if (!options.input) throw new CliException('MISSING_INPUT', '--input is required', undefined, 2);
  return options.input;
}

export function summarize(data: ParsedAnalysis) {
  const analyses = Array.isArray(data.header?.analyses) ? data.header.analyses : undefined;
  const metadata = data.payload.metadata ?? data.header?.videoMetadata;
  const frameCount = Array.isArray(data.payload.landmarks3d)
    ? data.payload.landmarks3d.length
    : Array.isArray(data.payload.ballList)
      ? data.payload.ballList.length
      : Array.isArray(data.payload.batList)
        ? data.payload.batList.length
        : undefined;

  return {
    type: data.type,
    kind: data.kind,
    version: data.version,
    size: data.size,
    jsonSize: data.jsonSize,
    videoCount: data.videoCount,
    frameCount,
    metadata,
    analyses,
  };
}
