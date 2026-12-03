import { readFile, writeFile } from 'node:fs/promises';
import * as ort from 'onnxruntime-web';

const [modelPath, outputPath] = process.argv.slice(2);
if (!modelPath || !outputPath) throw new Error('Expected model and output paths');
ort.env.wasm.numThreads = 1;
const session = await ort.InferenceSession.create(new Uint8Array(await readFile(modelPath)), { executionProviders: ['wasm'] });
try {
  const input = new Float32Array(640 * 640 * 3).fill(64 / 255);
  const outputs = await session.run({ 'x:0': new ort.Tensor('float32', input, [1, 640, 640, 3]) });
  const values = outputs['Identity:0'].data;
  await writeFile(outputPath, Buffer.from(values.buffer, values.byteOffset, values.byteLength));
} finally {
  await session.release();
}
