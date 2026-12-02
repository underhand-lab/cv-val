import type { Tensor, InferenceSession } from 'onnxruntime-web';
import type { PipelineManifest } from './manifest';
import { inferenceTiming, readTargetSchemas, type InferenceTiming } from './result';
import { verifyAssetHash } from '../wasm/compile-package';
import { openMapper } from './mapper';

export type PipelineFrame = { pixels: Uint8Array; width: number; height: number; frameIndex: number; timestampUs: number };
type OpenSession = (bytes: Uint8Array<ArrayBuffer>) => Promise<InferenceSession>;
type Stage = PipelineManifest['stages'][number];
type Run = (values: unknown[], tensors: Set<Tensor>) => Promise<unknown[]> | unknown[];

function prepare(stage: Extract<Stage, { type: 'builtin' }>, TensorClass: typeof Tensor): Run {
  const { width, height } = stage.params ?? {};
  const output = Object.values(stage.outputs);
  const nhwc = stage.operation === 'image.rgb-nhwc-square.v1';
  if ((!nhwc && stage.operation !== 'image.rgb-nchw.v1') || typeof width !== 'number' || typeof height !== 'number' ||
      !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 1024 || height > 1024 ||
      Object.values(stage.inputs).map(input => input.type).join() !== 'frame' ||
      output.join() !== 'tensor,transform') throw new Error('Unsupported frame preprocessing contract');
  return ([value], tensors) => {
    const frame = value as PipelineFrame;
    const plane = width * height;
    const data = new Float32Array(plane * 3);
    const sourceWidth = nhwc ? Math.max(frame.width, frame.height) : frame.width;
    const sourceHeight = nhwc ? sourceWidth : frame.height;
    const pixel = (x: number, y: number, channel: number) =>
      x < frame.width && y < frame.height ? frame.pixels[(y * frame.width + x) * 3 + channel] : 0;
    for (let y = 0; y < height; y++) {
      const row = y * sourceHeight / height;
      const top = Math.floor(row), bottom = Math.min(top + 1, sourceHeight - 1);
      const fy = row - top;
      for (let x = 0; x < width; x++) {
        const column = x * sourceWidth / width;
        const left = Math.floor(column), right = Math.min(left + 1, sourceWidth - 1);
        const fx = column - left;
        const target = y * width + x;
        for (let channel = 0; channel < 3; channel++) {
          const a = pixel(left, top, channel) * (1 - fx) + pixel(right, top, channel) * fx;
          const b = pixel(left, bottom, channel) * (1 - fx) + pixel(right, bottom, channel) * fx;
          data[nhwc ? target * 3 + channel : target + channel * plane] = (a * (1 - fy) + b * fy) / 255;
        }
      }
    }
    const tensor = new TensorClass('float32', data, nhwc ? [1, height, width, 3] : [1, 3, height, width]);
    tensors.add(tensor);
    return [tensor, Float32Array.of(frame.width, frame.height, width, height, sourceWidth, sourceHeight)];
  };
}

async function onnx(stage: Extract<Stage, { type: 'onnx' }>, data: Uint8Array<ArrayBuffer>, openSession: OpenSession): Promise<Run> {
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

async function openStage(stage: Stage, load: (path: string) => Promise<Uint8Array<ArrayBuffer>>, openSession: OpenSession, TensorClass: typeof Tensor): Promise<Run> {
  if (stage.type === 'builtin') return prepare(stage, TensorClass);
  if (stage.type === 'onnx') return onnx(stage, await load(stage.model), openSession);
  const types = Object.values(stage.inputs).map(port => port.type);
  if (Object.values(stage.outputs).join() !== 'result' ||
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
  for (const stage of manifest.stages) stages.push(await openStage(stage, load, openSession, TensorClass));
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
