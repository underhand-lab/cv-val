import { ENTRY_LIMIT, MANIFEST_LIMIT, PACKAGE_LIMIT, validPath } from '../validation';

export type PortType = 'frame' | 'timestamp_us' | 'tensor' | 'transform' | 'result';
type Input = { from: string; type: PortType };
type Stage = {
  id: string;
  inputs: Record<string, Input>;
  outputs: Record<string, PortType>;
} & (
  | { type: 'builtin'; operation: string; params?: Record<string, unknown> }
  | { type: 'onnx'; model: string }
  | { type: 'wasm'; module: string }
);
export interface PipelineManifest {
  schemaVersion: 3;
  id: string;
  version: string;
  label: string;
  targets: Record<string, { label: string; schemaId: string; schema: string }>;
  stages: Stage[];
  outputs: Record<string, string>;
  files: { path: string; size: number; sha256: string }[];
}

export const builtInTargets = new Set(['pose', 'ball', 'bat']);
const slug = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const namespaced = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/;
export function validTargetId(id: string) {
  return id.length <= 96 && (builtInTargets.has(id) || namespaced.test(id));
}

export function validTargetSchemaId(target: string, id: string) {
  return id.length <= 120 && id.startsWith(target + '.') && namespaced.test(id) && /\.v[1-9]\d*$/.test(id);
}

const port = /^[a-zA-Z_][a-zA-Z0-9_:/-]{0,127}$/;
const types = new Set(['frame', 'timestamp_us', 'tensor', 'transform', 'result']);

export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown, maximum = 120): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maximum;
}

function readFiles(value: unknown) {
  if (!Array.isArray(value) || !value.length || value.length >= ENTRY_LIMIT) throw new Error('Invalid pipeline file list');
  const paths = new Set<string>();
  let bytes = 0;
  for (const file of value) {
    if (!object(file) || typeof file.path !== 'string' || !file.path.startsWith('assets/') ||
        !validPath(file.path) || paths.has(file.path) || typeof file.sha256 !== 'string' ||
        !/^[a-f0-9]{64}$/.test(file.sha256) || typeof file.size !== 'number' ||
        !Number.isSafeInteger(file.size) || file.size < 1) throw new Error('Invalid pipeline asset declaration');
    paths.add(file.path);
    bytes += file.size;
  }
  if (bytes > PACKAGE_LIMIT) throw new Error('Pipeline package is too large');
  for (const path of paths) {
    const parts = path.split('/');
    parts.pop();
    while (parts.length) {
      if (paths.has(parts.join('/'))) throw new Error('Pipeline asset path conflict');
      parts.pop();
    }
  }
  return paths;
}

function requireFile(path: unknown, suffix: string, files: Set<string>) {
  if (typeof path !== 'string' || !path.endsWith(suffix) || !files.has(path)) {
    throw new Error(`Missing or invalid pipeline asset: ${String(path)}`);
  }
}

function validateStages(stages: unknown, files: Set<string>) {
  if (!Array.isArray(stages) || !stages.length || stages.length > 64) throw new Error('Invalid stage list');
  const ports = new Map<string, PortType>([['$input.frame', 'frame'], ['$input.timestamp_us', 'timestamp_us']]);
  const seen = new Set(['input']);
  let hasOnnx = false;
  for (const stage of stages) {
    if (!object(stage) || !text(stage.id, 64) || !slug.test(stage.id) || seen.has(stage.id) ||
        !object(stage.inputs) || !Object.keys(stage.inputs).length ||
        !object(stage.outputs) || !Object.keys(stage.outputs).length) throw new Error('Invalid pipeline stage');
    seen.add(stage.id);
    switch (stage.type) {
      case 'builtin':
        if (!text(stage.operation) || !namespaced.test(stage.operation) ||
            (stage.params !== undefined && !object(stage.params))) throw new Error('Invalid built-in operation');
        break;
      case 'onnx':
        requireFile(stage.model, '.onnx', files);
        hasOnnx = true;
        break;
      case 'wasm':
        requireFile(stage.module, '.wasm', files);
        break;
      default: throw new Error('Unsupported pipeline stage type');
    }
    for (const [name, input] of Object.entries(stage.inputs)) {
      if (!port.test(name) || !object(input) || typeof input.from !== 'string' ||
          !types.has(input.type as string) || ports.get(input.from) !== input.type) {
        throw new Error(`Invalid input port: ${stage.id}.${name}`);
      }
    }
    for (const [name, type] of Object.entries(stage.outputs)) {
      if (!port.test(name) || !types.has(type as string)) throw new Error(`Invalid output port: ${stage.id}.${name}`);
      ports.set(`$${stage.id}.${name}`, type as PortType);
    }
  }
  if (!hasOnnx) throw new Error('ONNX stage is required');
  return ports;
}

export function readPipelineManifest(json: string): PipelineManifest {
  if (new TextEncoder().encode(json).length > MANIFEST_LIMIT) throw new Error('Oversized pipeline manifest');
  const value: unknown = JSON.parse(json);
  if (!object(value) || value.schemaVersion !== 3 || !text(value.id, 64) || !slug.test(value.id) ||
      !text(value.version, 40) || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value.version) ||
      !text(value.label) || !object(value.targets) || !object(value.outputs)) throw new Error('Invalid pipeline manifest');
  const files = readFiles(value.files);
  const ports = validateStages(value.stages, files);
  const targets = Object.entries(value.targets);
  if (!targets.length || targets.length !== Object.keys(value.outputs).length) throw new Error('Target outputs do not match');
  for (const [id, target] of targets) {
    if (!validTargetId(id) || !object(target) || !text(target.label) ||
        !text(target.schemaId) || !validTargetSchemaId(id, target.schemaId)) throw new Error(`Invalid pipeline target: ${id}`);
    requireFile(target.schema, '.json', files);
    const output = value.outputs[id];
    if (typeof output !== 'string' || ports.get(output) !== 'result') throw new Error(`Missing result port for target: ${id}`);
  }
  return value as unknown as PipelineManifest;
}
