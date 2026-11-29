import { NodeAnalysisStorageAdapter } from './storage';
import { AnalysisKind } from '../schema/types';

const EXTENSIONS: Record<Exclude<AnalysisKind, 'unified'>, string> = {
  pose: '.cvp',
  ball: '.cvbl',
  bat: '.cvbt',
};

export function defaultAnalysisOutput(input: string, type: Exclude<AnalysisKind, 'unified'>): string {
  return `${input.replace(/\.[^/.]+$/, '')}${EXTENSIONS[type]}`;
}

export async function writeSingleAnalysisFile(
  payload: Record<string, unknown>,
  output: string,
  cwd: string,
): Promise<string> {
  const json = Buffer.from(JSON.stringify(payload));
  const header = Buffer.alloc(4);
  header.writeUInt32LE(json.byteLength, 0);
  const videoCount = Buffer.alloc(4);
  videoCount.writeUInt32LE(0, 0);
  return new NodeAnalysisStorageAdapter(cwd).write(output, Buffer.concat([header, json, videoCount]));
}
