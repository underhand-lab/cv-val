import path from 'node:path';
import { legacyTypes } from '../../compat/format';
import { NodeCliInputAdapter } from './input';
import { CliException } from '../schema/errors';
import { CliWarning, ParsedAnalysis } from '../schema/types';

const EXTENSION_TYPES: Record<string, ParsedAnalysis['type']> = {
  ...legacyTypes,
  '.cvval': 'unified',
};

function readJson(buffer: Buffer, offset: number, endian: 'le' | 'be') {
  if (buffer.byteLength < offset + 4) {
    throw new CliException('INVALID_HEADER', 'Missing JSON size header');
  }
  const jsonSize = endian === 'le' ? buffer.readUInt32LE(offset) : buffer.readUInt32BE(offset);
  const start = offset + 4;
  const end = start + jsonSize;
  if (jsonSize <= 0 || end > buffer.byteLength) {
    throw new CliException('INVALID_PAYLOAD_SIZE', 'JSON payload size is outside file bounds', {
      jsonSize,
      fileSize: buffer.byteLength,
    });
  }
  const payload = JSON.parse(buffer.subarray(start, end).toString('utf8')) as Record<string, unknown>;
  return { payload, jsonSize, nextOffset: end };
}

function readVideoSections(buffer: Buffer, offset: number, warnings: CliWarning[]) {
  if (buffer.byteLength < offset + 4) {
    warnings.push({ code: 'VIDEO_COUNT_MISSING', message: 'Video section count is missing.' });
    return undefined;
  }
  const videoCount = buffer.readUInt32LE(offset);
  let cursor = offset + 4;
  for (let i = 0; i < videoCount; i += 1) {
    if (buffer.byteLength < cursor + 4) {
      warnings.push({ code: 'VIDEO_SIZE_MISSING', message: `Video section ${i} size is missing.` });
      return videoCount;
    }
    const videoSize = buffer.readUInt32LE(cursor);
    cursor += 4 + videoSize;
    if (cursor > buffer.byteLength) {
      warnings.push({ code: 'VIDEO_SIZE_OUT_OF_BOUNDS', message: `Video section ${i} exceeds file size.` });
      return videoCount;
    }
  }
  if (cursor !== buffer.byteLength) {
    warnings.push({ code: 'TRAILING_BYTES', message: 'File has trailing bytes after declared sections.' });
  }
  return videoCount;
}

function parseSingle(buffer: Buffer, type: ParsedAnalysis['type']): ParsedAnalysis {
  const warnings: CliWarning[] = [];
  const { payload, jsonSize, nextOffset } = readJson(buffer, 0, 'le');
  const videoCount = readVideoSections(buffer, nextOffset, warnings);

  return {
    kind: type as ParsedAnalysis['kind'],
    type,
    payload,
    size: buffer.byteLength,
    jsonSize,
    videoCount,
    warnings,
  };
}

function parseUnified(buffer: Buffer): ParsedAnalysis {
  const warnings: CliWarning[] = [];
  const { payload: header, jsonSize, nextOffset } = readJson(buffer, 0, 'be');
  const analyses = Array.isArray(header.analyses) ? header.analyses : [];
  const videoSize = Number(header.videoSize ?? 0);
  let cursor = nextOffset + videoSize;

  if (!Number.isFinite(videoSize) || videoSize < 0 || cursor > buffer.byteLength) {
    throw new CliException('INVALID_PAYLOAD_SIZE', 'Unified video size is outside file bounds', { videoSize });
  }

  for (const item of analyses) {
    const size = Number((item as { size?: unknown }).size ?? 0);
    cursor += size;
  }
  cursor += Number(header.pipelineSize ?? 0);
  if (cursor !== buffer.byteLength) {
    warnings.push({ code: 'SIZE_MISMATCH', message: 'Unified analysis sizes do not match file length.' });
  }

  return {
    kind: 'unified',
    type: 'unified',
    version: String(header.version ?? ''),
    header,
    payload: header,
    size: buffer.byteLength,
    jsonSize,
    warnings,
  };
}

export async function readAnalysisFile(input: string, cwd: string): Promise<ParsedAnalysis> {
  const adapter = new NodeCliInputAdapter(cwd);
  const filePath = adapter.resolve(input);
  const ext = path.extname(filePath).toLowerCase();
  const type = EXTENSION_TYPES[ext];
  if (!type) {
    throw new CliException('UNSUPPORTED_EXTENSION', `Unsupported analysis extension: ${ext}`, { input });
  }

  const buffer = await adapter.read(input);
  return type === 'unified' ? parseUnified(buffer) : parseSingle(buffer, type);
}
