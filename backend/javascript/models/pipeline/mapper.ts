import { inspectMemory } from '@shared/models/wasm/module';

const outputLimit = 1024 * 1024;
export async function openMapper(bytes: Uint8Array<ArrayBuffer>) {
  inspectMemory(bytes);
  const module = await WebAssembly.compile(bytes);
  for (const item of WebAssembly.Module.imports(module)) {
    if (item.module !== 'cvval_stage' || item.kind !== 'function' ||
        !['input_size', 'input_read'].includes(item.name)) throw new Error('Unsupported mapper import');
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
  const { memory: exportedMemory, cv_stage_process: process, cv_stage_output_ptr: ptr,
    cv_stage_output_len: len } = instance.exports;
  if (!(exportedMemory instanceof WebAssembly.Memory) || typeof process !== 'function' ||
      typeof ptr !== 'function' || typeof len !== 'function') throw new Error('Invalid mapper exports');
  memory = exportedMemory;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  return (values: Uint8Array[]) => {
    inputs = values;
    try {
      if (process() !== 0) throw new Error('Mapper process failed');
      const size = len();
      const pointer = ptr();
      if (!Number.isInteger(size) || !Number.isInteger(pointer) || size < 1 || size > outputLimit ||
          pointer < 0 || pointer > memory.buffer.byteLength - size) throw new Error('Invalid mapper output range');
      return JSON.parse(decoder.decode(new Uint8Array(memory.buffer, pointer, size))) as unknown;
    } finally { inputs = []; }
  };
}
