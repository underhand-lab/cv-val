import Ajv, { type ValidateFunction } from 'ajv';
import { builtInTargets, object, validTargetId, validTargetSchemaId, type PipelineManifest } from './manifest';

const schemaLimit = 32 * 1024;
const number = { type: 'number' };
const confidence = { type: 'number', minimum: 0, maximum: 1 };
const point = { type: 'object', required: ['x', 'y'], properties: { x: number, y: number }, additionalProperties: false };
const builtInSchemas = {
  pose: {
    id: 'pose.joints.v1',
    definition: {
      type: 'object', required: ['joints'], additionalProperties: false,
      properties: { joints: { type: 'object', minProperties: 1, additionalProperties: point } },
    },
  },
  ball: {
    id: 'ball.position.v1',
    definition: {
      type: 'object', required: ['x', 'y'], additionalProperties: false,
      properties: { x: number, y: number, confidence },
    },
  },
  bat: {
    id: 'bat.bbox.v1',
    definition: {
      type: 'object', required: ['x', 'y', 'width', 'height'], additionalProperties: false,
      properties: { x: number, y: number, width: { ...number, exclusiveMinimum: 0 },
        height: { ...number, exclusiveMinimum: 0 }, confidence },
    },
  },
};

export interface TargetSchema {
  id: string;
  label?: string;
  sha256: string;
  definition: Record<string, unknown>;
}
export type TargetSchemas = ReadonlyMap<string, TargetSchema>;

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (!object(value)) return JSON.stringify(value);
  return `{${Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',')}}`;
}

function checkSchemaTree(root: Record<string, unknown>) {
  const pending: [unknown, number][] = [[root, 0]];
  while (pending.length) {
    const [value, depth] = pending.pop()!;
    if (depth > 24) throw new Error('Target schema is too deeply nested');
    if (Array.isArray(value)) {
      for (const child of value) pending.push([child, depth + 1]);
    } else if (object(value)) {
      for (const [key, child] of Object.entries(value)) {
        if (['$ref', '$id', '$schema', 'id', 'pattern', 'patternProperties', 'format'].includes(key)) {
          throw new Error(`Unsupported target schema keyword: ${key}`);
        }
        pending.push([child, depth + 1]);
      }
    }
  }
}

export async function readTargetSchemas(
  manifest: Pick<PipelineManifest, 'targets'>,
  readText: (path: string) => Promise<string>,
  existingHashes: ReadonlyMap<string, string> = new Map(),
): Promise<TargetSchemas> {
  const schemas = new Map<string, TargetSchema>();
  for (const [target, declaration] of Object.entries(manifest.targets)) {
    const bytes = new TextEncoder().encode(await readText(declaration.schema));
    if (bytes.length > schemaLimit) throw new Error('Oversized target schema');
    const definition: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!object(definition) || definition.type !== 'object') throw new Error('Expected an object target schema');
    checkSchemaTree(definition);
    const source = canonical(definition);
    if (builtInTargets.has(target)) {
      const builtIn = builtInSchemas[target as keyof typeof builtInSchemas];
      if (builtIn.id !== declaration.schemaId || canonical(builtIn.definition) !== source) {
        throw new Error(`Unsupported built-in target schema: ${target}`);
      }
    }
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
    const sha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    const existing = existingHashes.get(declaration.schemaId);
    if (existing && existing !== sha256) throw new Error(`Target schema conflict: ${declaration.schemaId}`);
    compileSchema(definition);
    schemas.set(target, { id: declaration.schemaId, label: declaration.label, sha256, definition });
  }
  return schemas;
}

function compileSchema(schema: Record<string, unknown>): ValidateFunction {
  return new Ajv({ ownProperties: true }).compile(schema);
}

export interface FrameTiming {
  frameIndex: number;
  timestampUs: number;
}
export type InferenceTiming = FrameTiming & { inferenceTimestampMs: number };

function validTiming(frame: FrameTiming, previous?: FrameTiming) {
  return Number.isSafeInteger(frame.frameIndex) && frame.frameIndex === (previous ? previous.frameIndex + 1 : 0) &&
    Number.isSafeInteger(frame.timestampUs) && frame.timestampUs >= (previous?.timestampUs ?? 0);
}

export function inferenceTiming(frame: FrameTiming, previous?: InferenceTiming): InferenceTiming {
  if (!validTiming(frame, previous)) throw new Error('Invalid presentation frame timing');
  const inferenceTimestampMs = Math.max(Math.round(frame.timestampUs / 1000), (previous?.inferenceTimestampMs ?? -1) + 1);
  return { ...frame, inferenceTimestampMs };
}

type Observations =
  | { status: 'detected'; items: Record<string, unknown>[] }
  | { status: 'not_detected' | 'unprocessed'; items: [] };

export interface PipelineResult {
  schemaVersion: 1;
  packageId: string;
  packageVersion: string;
  targets: Record<string, TargetSchema>;
  frames: (FrameTiming & { targets: Record<string, Observations> })[];
}

export function validatePipelineResult(result: unknown, manifest: Pick<PipelineManifest, 'id' | 'version'>, schemas: TargetSchemas): asserts result is PipelineResult {
  if (!object(result) || result.schemaVersion !== 1 || result.packageId !== manifest.id ||
      result.packageVersion !== manifest.version || !object(result.targets) || !Array.isArray(result.frames) ||
      Object.keys(result.targets).length !== schemas.size) throw new Error('Invalid pipeline result envelope');
  const validators = new Map<string, ValidateFunction>();
  for (const [id, expected] of schemas) {
    const schema = result.targets[id];
    if (!object(schema) || schema.id !== expected.id || schema.sha256 !== expected.sha256 ||
        canonical(schema.definition) !== canonical(expected.definition)) throw new Error(`Result schema mismatch: ${id}`);
    validators.set(id, compileSchema(expected.definition));
  }
  let previous: FrameTiming | undefined;
  for (const frame of result.frames) {
    if (!object(frame) || !validTiming(frame as unknown as FrameTiming, previous) ||
        Object.hasOwn(frame, 'inferenceTimestampMs') || !object(frame.targets) ||
        Object.keys(frame.targets).length !== schemas.size) throw new Error('Invalid pipeline result frame');
    for (const [id, validate] of validators) {
      const output = frame.targets[id];
      if (!object(output) || !Array.isArray(output.items) || (output.status === 'detected'
        ? !output.items.length || !output.items.every(item => validate(item))
        : !['not_detected', 'unprocessed'].includes(output.status as string) || output.items.length !== 0)) {
        throw new Error(`Invalid target result: ${id}`);
      }
    }
    previous = frame as unknown as FrameTiming;
  }
}

export const PIPELINE_RESULT_LIMIT = 128 * 1024 * 1024;

export async function readPipelineResult(json: string): Promise<PipelineResult> {
  if (json.length > PIPELINE_RESULT_LIMIT || new TextEncoder().encode(json).byteLength > PIPELINE_RESULT_LIMIT) {
    throw new Error('Pipeline result exceeds size limit');
  }
  const result: unknown = JSON.parse(json);
  if (!object(result) || typeof result.packageId !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(result.packageId) ||
      typeof result.packageVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(result.packageVersion) ||
      !object(result.targets) || !Object.keys(result.targets).length) throw new Error('Invalid saved pipeline result');
  const declarations: PipelineManifest['targets'] = {};
  const definitions = new Map<string, string>();
  for (const [id, schema] of Object.entries(result.targets)) {
    if (!validTargetId(id) || !object(schema) || typeof schema.id !== 'string' ||
        !validTargetSchemaId(id, schema.id) || !object(schema.definition) ||
        (schema.label !== undefined && (typeof schema.label !== 'string' || !schema.label.trim() || schema.label.length > 120))) {
      throw new Error(`Invalid saved target schema: ${id}`);
    }
    definitions.set(id, JSON.stringify(schema.definition));
    declarations[id] = { label: typeof schema.label === 'string' ? schema.label : id, schemaId: schema.id, schema: id };
  }
  const schemas = await readTargetSchemas({ targets: declarations }, async id => definitions.get(id)!);
  validatePipelineResult(result, { id: result.packageId, version: result.packageVersion }, schemas);
  return result;
}
