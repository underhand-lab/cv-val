import { createRequire } from 'node:module';
import type { EngineHost } from '../../../../models/shared/wasm/module';

type NativeGpu = {
  open(): object | null;
  close(context: object): void;
  create(context: object, width: number, height: number): number;
  release(context: object, id: number): number;
  upload(context: object, id: number, pixels: Float32Array): number;
  download(context: object, id: number, pixels: Float32Array): number;
  run(context: object, destination: number, inputs: Int32Array, shader: string): number;
};

const load = createRequire(import.meta.url);
const decoder = new TextDecoder('utf-8', { fatal: true });

export function nativeGpuHost(capability: string): EngineHost | undefined {
  if (process.platform !== 'darwin' || capability !== 'webgl2-rgba32f-v2') return;
  let addon: NativeGpu;
  let context: object | null;
  try {
    addon = load('./native-cgl.node') as NativeGpu;
    context = addon.open();
  } catch { return; }
  if (!context) return;
  const handle = context;
  const sizes = new Map<number, number>();
  let memory: WebAssembly.Memory | undefined;
  const create = (width: number, height: number) => {
    const id = addon.create(handle, width, height);
    if (id > 0) sizes.set(id, width * height * 4);
    return id;
  };
  const release = (id: number) => {
    sizes.delete(id);
    return addon.release(handle, id);
  };
  const transfer = (id: number, pointer: number, upload: boolean) => {
    const count = sizes.get(id);
    if (!count || !memory) return -1;
    try {
      const pixels = new Float32Array(memory.buffer, pointer, count);
      return upload ? addon.upload(handle, id, pixels) : addon.download(handle, id, pixels);
    } catch { return -1; }
  };
  function draw(source: number, length: number, ids: Int32Array, destination: number) {
    if (!memory || length < 1 || length > 16384) return -1;
    try {
      const shader = decoder.decode(new Uint8Array(memory.buffer, source, length));
      return addon.run(handle, destination, ids, shader);
    } catch { return -1; }
  }
  function run(source: number, length: number, inputs: number, count: number, destination: number) {
    if (!memory || count < 1 || count > 8) return -1;
    try {
      return draw(source, length, new Int32Array(memory.buffer, inputs, count), destination);
    } catch { return -1; }
  }
  return {
    imports: {
      env: { emscripten_notify_memory_growth: () => {} },
      cvval_webgl2: {
        create, release,
        upload: (id: number, pointer: number) => transfer(id, pointer, true),
        download: (id: number, pointer: number) => transfer(id, pointer, false),
        run,
        dispatch(source: number, length: number, inputPointer: number, outputPointer: number, width: number, height: number) {
          const input = create(width, height);
          const output = create(width, height);
          try {
            if (input < 0 || output < 0 || transfer(input, inputPointer, true) ||
                draw(source, length, Int32Array.of(input), output)) return -1;
            return transfer(output, outputPointer, false);
          } finally {
            if (input > 0) release(input);
            if (output > 0) release(output);
          }
        },
      },
    },
    setMemory(value) { memory = value; },
    dispose() {
      memory = undefined;
      sizes.clear();
      addon.close(handle);
    },
  };
}
