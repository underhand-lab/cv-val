import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import * as tf from '@tensorflow/tfjs';
import * as ort from 'onnxruntime-web';

const [models, inputRgb] = process.argv.slice(2);
if (!models || !inputRgb) throw new Error('Usage: node scripts/model-packages/verify-yolo11n-onnx.mjs <onnx-dir> <640x640-rgb24>');
const pixels = await readFile(inputRgb);
const shape = [1, 640, 640, 3];
assert.equal(pixels.length, 640 * 640 * 3);
const input = Float32Array.from(pixels, pixel => pixel / 255);
ort.env.wasm.numThreads = 1;
await tf.setBackend('cpu');
await tf.ready();

for (const [variant, directory, names] of [
  ['ball', 'yolo11n_web_model', ['Identity:0']],
  ['bat', 'yolo11n-seg_web_model', ['Identity:0', 'Identity_1:0']],
]) {
  const root = path.join('public/external/models/yolo11', directory);
  const { modelTopology, weightsManifest } = JSON.parse(await readFile(path.join(root, 'model.json'), 'utf8'));
  const shards = await Promise.all(weightsManifest.flatMap(group => group.paths.map(file => readFile(path.join(root, file)))));
  const model = await tf.loadGraphModel(tf.io.fromMemory({
    modelTopology, weightSpecs: weightsManifest.flatMap(group => group.weights), weightData: Uint8Array.from(Buffer.concat(shards)).buffer,
  }));
  const tensor = tf.tensor(input, shape);
  let baseline;
  let runtime;
  try {
    baseline = await model.executeAsync(tensor, names);
    runtime = await ort.InferenceSession.create(new Uint8Array(await readFile(path.join(models, `yolo11n-${variant}.onnx`))),
      { executionProviders: ['wasm'] });
    assert.deepEqual(runtime.inputNames, ['x:0']);
    const returned = await runtime.run({ 'x:0': new ort.Tensor('float32', input, shape) });
    for (const [index, reference] of [baseline].flat().entries()) {
      const output = returned[names[index]];
      assert.deepEqual(output.dims, reference.shape);
      const expected = await reference.data();
      let maxError = 0;
      let mismatches = 0;
      for (let element = 0; element < expected.length; element++) {
        const error = Math.abs(output.data[element] - expected[element]);
        maxError = Math.max(maxError, error);
        if (!(error <= 0.001 + 0.0001 * Math.abs(expected[element]))) mismatches++;
      }
      console.log(JSON.stringify({ variant, output: names[index], dims: output.dims, maxError, mismatches }));
      assert.equal(mismatches, 0, `${variant} ${names[index]} tensor parity failed`);
    }
  } finally {
    tf.dispose([tensor, baseline]);
    model.dispose();
    await runtime?.release();
  }
}
