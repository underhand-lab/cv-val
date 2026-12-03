import { readFile } from 'node:fs/promises';
import path from 'node:path';
import * as tf from '@tensorflow/tfjs';
import { YOLOBallDetector, type BallGraph } from '@apps/features/track-ball/detector/yolo';
import { YOLOBatDetector } from '@apps/features/track-bat/detector/yolo';
import type { WasmFrame } from '@shared/models/wasm/instance';

async function readGraph(entrypoint: string): Promise<BallGraph> {
  const graph = JSON.parse(await readFile(entrypoint, 'utf8'));
  const groups = graph.weightsManifest as tf.io.WeightsManifestConfig;
  const buffers = await Promise.all(groups.flatMap(group =>
    group.paths.map(name => readFile(path.join(path.dirname(entrypoint), name)))));
  const weights = Uint8Array.from(Buffer.concat(buffers));
  return tf.loadGraphModel(tf.io.fromMemory({
    modelTopology: graph.modelTopology,
    weightSpecs: groups.flatMap(group => group.weights),
    weightData: weights.buffer,
    format: graph.format,
    generatedBy: graph.generatedBy,
    convertedBy: graph.convertedBy,
  }));
}

export async function createYolo(entrypoint: string, bat: boolean, onnx: boolean) {
  await tf.setBackend('cpu');
  await tf.ready();
  const graph = onnx
    ? await (await import('./onnx')).readOnnxGraph(entrypoint)
    : await readGraph(entrypoint);
  const ballDetector = new YOLOBallDetector('', 32);
  const batDetector = new YOLOBatDetector('', 34);

  return {
    async process({ pixels, width, height }: WasmFrame) {
      const input = tf.tidy(() => {
        const image = tf.tensor3d(pixels, [height, width, 3], 'int32');
        const size = Math.max(width, height);
        const x = bat ? Math.floor((size - width) / 2) : 0;
        const y = bat ? Math.floor((size - height) / 2) : 0;
        const padded = tf.pad(image, [[y, size - height - y], [x, size - width - x], [0, 0]]);
        return tf.image.resizeBilinear(padded, [640, 640]).div(255).expandDims(0) as tf.Tensor4D;
      });
      let output: tf.Tensor | tf.Tensor[] | undefined;
      try {
        output = await graph.execute(input);
        if (!bat) return await ballDetector.postProcess(output, width, height);
        if (!Array.isArray(output) || output.length !== 2) throw new Error('Invalid YOLO bat outputs');
        const boxes = output.find(tensor => tensor.rank === 3 && tensor.shape[1] === 116);
        const proto = output.find(tensor => tensor !== boxes && tensor.shape.includes(32) && tensor.shape.includes(160));
        if (!boxes || !proto) throw new Error('Invalid YOLO bat output shapes');
        return await batDetector.postProcess([boxes, proto], width, height);
      } finally {
        tf.dispose([input, output]);
      }
    },
    async dispose() { await graph.dispose(); },
  };
}
