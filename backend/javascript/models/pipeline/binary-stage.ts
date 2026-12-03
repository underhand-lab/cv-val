import type { Tensor } from 'onnxruntime-web';
import { inspectMemory } from '@shared/models/wasm/module';
import type { PipelineFrame } from './runner';

const outputLimit = 64 * 1024 * 1024;

export function encodeStageFrame(frame: PipelineFrame): Uint8Array {
  const { width, height, pixels } = frame;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
      pixels.length !== width * height * 3 || pixels.length > outputLimit) throw new Error('Invalid stage frame');
  const bytes = new Uint8Array(8 + pixels.length);
  const header = new DataView(bytes.buffer);
  header.setUint32(0, width, true);
  header.setUint32(4, height, true);
  bytes.set(pixels, 8);
  return bytes;
}

export async function openBinaryStage(bytes: Uint8Array<ArrayBuffer>, outputTypes: readonly string[], TensorClass: typeof Tensor) {
  inspectMemory(bytes);
  const module = await WebAssembly.compile(bytes);
  for (const item of WebAssembly.Module.imports(module)) {
    if (item.module !== 'cvval_stage' || item.kind !== 'function' ||
        !['input_size', 'input_read'].includes(item.name)) throw new Error('Unsupported binary stage import');
  }
  let inputs: Uint8Array[] = [];
  let memory: WebAssembly.Memory;
  const instance = await WebAssembly.instantiate(module, { cvval_stage: {
    input_size(index: number) { return inputs[index]?.byteLength ?? -1; },
    input_read(index: number, pointer: number, length: number) {
      const input = inputs[index];
      if (!input || length !== input.byteLength || pointer < 0 || pointer > memory.buffer.byteLength - length) return -1;
      new Uint8Array(memory.buffer, pointer, length).set(input);
      return length;
    },
  } });
  const { memory: exported, cv_stage_process: process, cv_stage_output_ptr: ptr, cv_stage_output_len: len } = instance.exports;
  if (!(exported instanceof WebAssembly.Memory) || typeof process !== 'function' || typeof ptr !== 'function' || typeof len !== 'function') {
    throw new Error('Invalid binary stage exports');
  }
  memory = exported;
  return (values: Uint8Array[], tensors: Set<Tensor>) => {
    inputs = values;
    try {
      if (process() !== 0) throw new Error('Binary stage process failed');
      return outputTypes.map((type, index) => {
        const pointer = ptr(index), size = len(index);
        if (!Number.isInteger(pointer) || !Number.isInteger(size) || pointer < 0 || size < 4 || size > outputLimit ||
            pointer > memory.buffer.byteLength - size) throw new Error('Invalid binary stage output');
        const data = new Uint8Array(memory.buffer, pointer, size).slice();
        const view = new DataView(data.buffer);
        if (type === 'transform') {
          if (size % 4) throw new Error('Invalid transform output');
          return new Float32Array(data.buffer);
        }
        if (type !== 'tensor') throw new Error('Unsupported binary stage output type');
        const rank = view.getUint32(0, true);
        if (rank < 1 || rank > 8 || size < 4 + rank * 4) throw new Error('Invalid tensor rank');
        const shape = Array.from({ length: rank }, (_, i) => view.getUint32(4 + i * 4, true));
        const count = shape.reduce((product, dimension) => product * dimension, 1);
        if (!shape.every(dimension => dimension > 0) || !Number.isSafeInteger(count) || count > 16 * 1024 * 1024 ||
            size !== 4 + rank * 4 + count * 4) throw new Error('Invalid tensor shape');
        const tensor = new TensorClass('float32', new Float32Array(data.buffer, 4 + rank * 4), shape);
        tensors.add(tensor);
        return tensor;
      });
    } finally { inputs = []; }
  };
}
