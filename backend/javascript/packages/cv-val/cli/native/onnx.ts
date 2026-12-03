import { readFile } from 'node:fs/promises';
import * as ort from 'onnxruntime-web';
import { tensor, type Tensor4D } from '@tensorflow/tfjs';
import type { BallGraph } from '@apps/features/track-ball/detector/yolo';

export async function openOnnxSession(bytes: Uint8Array) {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = {
    mjs: new URL('./ort-wasm-simd-threaded.mjs', import.meta.url),
    wasm: new URL('./ort-wasm-simd-threaded.wasm', import.meta.url),
  };
  return ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
}

export async function readOnnxGraph(entrypoint: string): Promise<BallGraph> {
  const session = await openOnnxSession(await readFile(entrypoint));
  if (session.inputNames.length !== 1 || session.outputNames.length !== 1) {
    await session.release();
    throw new Error('ONNX ball model must have one input and one output');
  }
  const [inputName] = session.inputNames;
  const [outputName] = session.outputNames;
  return {
    async execute(image: Tensor4D) {
      const input = new ort.Tensor('float32', await image.data() as Float32Array, image.shape);
      let output: ort.Tensor | undefined;
      try {
        output = (await session.run({ [inputName]: input }))[outputName];
        if (output.type !== 'float32' || output.dims.join(',') !== '1,84,8400') {
          throw new Error('Expected ONNX ball output shape [1, 84, 8400]');
        }
        return tensor(output.data as Float32Array, [...output.dims]);
      } finally {
        output?.dispose();
        input.dispose();
      }
    },
    dispose: () => session.release(),
  };
}
