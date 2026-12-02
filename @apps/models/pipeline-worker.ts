import * as ort from 'onnxruntime-web/wasm';
import type { PipelineManifest } from '@shared/models/pipeline/manifest';
import { openPipeline, type PipelineFrame } from '@shared/models/pipeline/runner';

export type PipelineRequest =
    | { manifest: PipelineManifest; assets: Record<string, Uint8Array<ArrayBuffer>>; wasm: string; mjs: string }
    | PipelineFrame;

let pipeline: Awaited<ReturnType<typeof openPipeline>>;
self.onmessage = async ({ data }: MessageEvent<PipelineRequest>) => {
    try {
        if ('manifest' in data) {
            ort.env.wasm.numThreads = 1;
            ort.env.wasm.wasmPaths = { wasm: data.wasm, mjs: data.mjs };
            pipeline = await openPipeline(data.manifest, async path => data.assets[path],
                bytes => ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] }), ort.Tensor);
            self.postMessage({ value: pipeline.targets });
        } else {
            self.postMessage({ value: await pipeline.process(data) });
        }
    } catch (error) {
        self.postMessage({ error: error instanceof Error ? error.message : String(error) });
    }
};
