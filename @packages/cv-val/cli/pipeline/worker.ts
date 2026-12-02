import { readFile } from 'node:fs/promises';
import { Tensor } from 'onnxruntime-web';
import { parentPort } from 'node:worker_threads';
import type { PipelineManifest } from '@shared/models/pipeline/manifest';
import { openPipeline, type PipelineFrame } from '@shared/models/pipeline/runner';
import { openOnnxSession } from '../native/onnx';

if (!parentPort) throw new Error('Pipeline requires a worker');
const port = parentPort;
let pipeline: Awaited<ReturnType<typeof openPipeline>>;

port.on('message', async (request: { manifest: PipelineManifest; assets: Record<string, string> } | PipelineFrame) => {
  try {
    if ('manifest' in request) {
      pipeline = await openPipeline(request.manifest,
        async path => new Uint8Array(await readFile(request.assets[path])), openOnnxSession, Tensor);
      port.postMessage({ value: pipeline.targets });
    } else {
      port.postMessage({ value: await pipeline.process(request) });
    }
  } catch (error) {
    port.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
});
