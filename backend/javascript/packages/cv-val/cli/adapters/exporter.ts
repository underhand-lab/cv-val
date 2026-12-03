import path from 'node:path';
import { NodeAnalysisStorageAdapter } from './storage';
import { ParsedAnalysis } from '../schema/types';

function flattenRows(data: ParsedAnalysis): Record<string, unknown>[] {
  if (Array.isArray(data.payload.landmarks3d)) {
    return data.payload.landmarks3d.map((value, frame) => ({ frame, landmarks3d: JSON.stringify(value) }));
  }
  if (Array.isArray(data.payload.ballList)) {
    return data.payload.ballList.map((value, frame) => ({ frame, value: JSON.stringify(value) }));
  }
  if (Array.isArray(data.payload.batList)) {
    return data.payload.batList.map((value, frame) => ({ frame, value: JSON.stringify(value) }));
  }
  return [{ value: JSON.stringify(data.payload) }];
}

function toCsv(rows: Record<string, unknown>[]): string {
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const escape = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  return [headers.join(','), ...rows.map((row) => headers.map((key) => escape(row[key])).join(','))].join('\n');
}

export async function exportAnalysis(
  data: ParsedAnalysis,
  input: string,
  cwd: string,
  format: 'json' | 'csv',
  output?: string,
): Promise<string> {
  const inputPath = path.resolve(cwd, input);
  const storage = new NodeAnalysisStorageAdapter(cwd);
  const outputPath = output ?? `${inputPath.replace(/\.[^/.]+$/, '')}.${format}`;
  const content = format === 'json'
    ? `${JSON.stringify(data.payload, null, 2)}\n`
    : `${toCsv(flattenRows(data))}\n`;

  return storage.write(outputPath, content);
}
