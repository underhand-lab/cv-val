import type { Tensor, InferenceSession } from 'onnxruntime-web';
import type { PipelineManifest } from './manifest';
import { inferenceTiming, readTargetSchemas, type InferenceTiming } from './result';
import { verifyAssetHash } from '../../../../frontend/shared/shared/models/wasm/compile-package';
import type { GpuHostFactory } from '../../../../frontend/shared/shared/models/wasm/instance';
import { openWasmBackend } from './wasm-backend';
import { openMapper } from './mapper';
import { encodeStageFrame, openBinaryStage } from './binary-stage';

export type PipelineFrame = { pixels: Uint8Array; width: number; height: number; frameIndex: number; timestampUs: number };
type OpenSession = (bytes: Uint8Array<ArrayBuffer>) => Promise<InferenceSession>;
type Stage = PipelineManifest['stages'][number];
type Run = (values: unknown[], tensors: Set<Tensor>) => Promise<unknown[]> | unknown[];

async function onnx(stage: Extract<Stage, { type: 'onnx' }>, load: (path: string) => Promise<Uint8Array<ArrayBuffer>>, openSession: OpenSession, files: PipelineManifest['files']): Promise<Run> {
  let data: Uint8Array<ArrayBuffer>;
  if (stage.modelParts) {
    const paths = [stage.model, ...stage.modelParts];
    data = new Uint8Array(paths.reduce((size, path) => size + files.find(file => file.path === path)!.size, 0));
    let offset = 0;
    for (const path of paths) {
      const part = await load(path);
      data.set(part, offset);
      offset += part.byteLength;
    }
  } else {
    data = await load(stage.model);
  }
  const session = await openSession(data);
  const inputs = Object.keys(stage.inputs);
  const outputs = Object.keys(stage.outputs);
  if (inputs.length !== session.inputNames.length || !inputs.every(name => session.inputNames.includes(name)) ||
      outputs.length !== session.outputNames.length || !outputs.every(name => session.outputNames.includes(name)) ||
      !Object.values(stage.inputs).every(port => port.type === 'tensor') ||
      !Object.values(stage.outputs).every(type => type === 'tensor')) {
    await session.release();
    throw new Error('ONNX port names or types do not match the stage');
  }
  return async (values, tensors) => {
    const result = await session.run(Object.fromEntries(inputs.map((name, i) => [name, values[i] as Tensor])));
    return outputs.map(name => {
      const tensor = result[name];
      tensors.add(tensor);
      if (tensor.type !== 'float32' || tensor.size > 16 * 1024 * 1024) throw new Error('Unsupported ONNX output tensor');
      return tensor;
    });
  };
}

function packInput(value: unknown, type: string) {
  if (type === 'timestamp_us') {
    const buffer = new ArrayBuffer(8);
    new DataView(buffer).setBigUint64(0, BigInt(value as number), true);
    return new Uint8Array(buffer);
  }
  const data = type === 'tensor' ? (value as Tensor).data : value;
  if (!(data instanceof Float32Array)) throw new Error('Expected CPU float32 stage input');
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

async function openStage(
  stage: Stage, load: (path: string) => Promise<Uint8Array<ArrayBuffer>>, openSession: OpenSession,
  TensorClass: typeof Tensor, files: PipelineManifest['files'], gpuHost?: GpuHostFactory,
): Promise<Run> {
  if (stage.type === 'onnx') return onnx(stage, load, openSession, files);
  if (stage.type === 'wasm-backend') {
    const process = await openWasmBackend(stage.package, files, load, gpuHost);
    return ([frame]) => [process(frame as PipelineFrame)];
  }
  const types = Object.values(stage.inputs).map(port => port.type);
  const outputTypes = Object.values(stage.outputs);
  if (outputTypes.length && outputTypes.every(type => type === 'tensor' || type === 'transform')) {
    if (types.some(type => !['frame', 'tensor', 'transform', 'timestamp_us'].includes(type))) {
      throw new Error('Unsupported binary stage input type');
    }
    const process = await openBinaryStage(await load(stage.module), outputTypes, TensorClass);
    return (values, tensors) => process(values.map((value, i) => types[i] === 'frame'
      ? encodeStageFrame(value as PipelineFrame) : packInput(value, types[i])), tensors);
  }
  if (outputTypes.join() !== 'result' ||
      types.some(type => !['tensor', 'transform', 'timestamp_us'].includes(type))) {
    throw new Error('Unsupported Wasm mapper port contract');
  }
  const process = await openMapper(await load(stage.module));
  return values => [process(values.map((value, i) => packInput(value, types[i])))];
}

export async function openPipeline(
  manifest: PipelineManifest,
  read: (path: string) => Promise<Uint8Array<ArrayBuffer>>,
  openSession: OpenSession,
  TensorClass: typeof Tensor,
  gpuHost?: GpuHostFactory,
) {
  const load = async (path: string) => {
    const file = manifest.files.find(file => file.path === path)!;
    const bytes = await read(path);
    if (bytes.length !== file.size) throw new Error(`Pipeline asset size mismatch: ${path}`);
    await verifyAssetHash(file, bytes);
    return bytes;
  };
  const schemas = await readTargetSchemas(manifest, async path => new TextDecoder().decode(await load(path)));
  const stages: Run[] = [];
  for (const stage of manifest.stages) stages.push(await openStage(stage, load, openSession, TensorClass, manifest.files, gpuHost));
  let previous: InferenceTiming | undefined;
  return {
    targets: Object.fromEntries(schemas),
    async process(frame: PipelineFrame) {
      previous = inferenceTiming({ frameIndex: frame.frameIndex, timestampUs: frame.timestampUs }, previous);
      const values = new Map<string, unknown>([['$input.frame', frame], ['$input.timestamp_us', frame.timestampUs]]);
      const tensors = new Set<Tensor>();
      try {
        for (const [index, stage] of manifest.stages.entries()) {
          try {
            const results = await stages[index](Object.values(stage.inputs).map(input => values.get(input.from)), tensors);
            Object.keys(stage.outputs).forEach((name, i) => values.set(`$${stage.id}.${name}`, results[i]));
          } catch (error) {
            throw new Error(`Stage ${stage.id}: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
        return Object.fromEntries(Object.entries(manifest.outputs).map(([id, name]) => [id, values.get(name)]));
      } finally { for (const tensor of tensors) tensor.dispose(); }
    },
  };
}
