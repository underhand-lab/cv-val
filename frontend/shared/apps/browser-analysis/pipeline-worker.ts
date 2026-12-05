import * as ort from 'onnxruntime-web/wasm';
import * as webgl from 'onnxruntime-web/webgl';
import * as webgpu from 'onnxruntime-web/webgpu';
import { webglEngineHost } from '@shared/models/wasm/webgl-engine-host';
import { errorMessage } from '@shared/utils/error-message';
import { observeWebGLContexts } from './webgl-context';
import type { PipelineManifest } from '@backend/pipeline/manifest';
import { openPipeline, type PipelineFrame } from '@backend/pipeline/runner';

export type PipelineRequest =
    | { manifest: PipelineManifest; assets: Record<string, Uint8Array<ArrayBuffer>>; wasm: string; mjs: string; gpuWasm: string; gpuMjs: string; provider: 'webgpu' | 'webgl' | 'wasm' }
    | PipelineFrame;

let pipeline: Awaited<ReturnType<typeof openPipeline>>;
const fallbackMarker = 'CVVAL_PROVIDER_FALLBACK:';
let contextLost = () => false;
let active = false;
let lossReported = false;

function checkContext() {
    if (contextLost()) throw new Error(fallbackMarker + 'WebGL context lost');
}

async function openSession(bytes: Uint8Array<ArrayBuffer>, provider: 'webgpu' | 'webgl' | 'wasm') {
    if (provider === 'wasm') return ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
    try {
        const runtime = provider === 'webgpu' ? webgpu : webgl;
        const session = await runtime.InferenceSession.create(bytes, { executionProviders: [provider] });
        return new Proxy(session, {
            get(target, property) {
                if (property === 'run') return (...args: Parameters<typeof session.run>) =>
                    target.run(...args).catch(error => { throw new Error(fallbackMarker + errorMessage(error, `${provider} inference failed`)); });
                const value = Reflect.get(target, property, target);
                return typeof value === 'function' ? value.bind(target) : value;
            },
        });
    } catch (error) {
        throw new Error(fallbackMarker + errorMessage(error, `${provider} initialization failed`));
    }
}
self.onmessage = async ({ data }: MessageEvent<PipelineRequest>) => {
    active = true;
    lossReported = false;
    try {
        if ('manifest' in data) {
            if (data.provider === 'webgl' && data.manifest.stages.some(stage => stage.type === 'onnx')) {
                contextLost = observeWebGLContexts(() => {
                    if (active && !lossReported) {
                        lossReported = true;
                        self.postMessage({ error: fallbackMarker + 'WebGL context lost', retryProvider: true });
                    }
                });
            }
            ort.env.wasm.numThreads = 1;
            ort.env.wasm.wasmPaths = { wasm: data.wasm, mjs: data.mjs };
            webgpu.env.wasm.numThreads = 1;
            webgpu.env.wasm.wasmPaths = { wasm: data.gpuWasm, mjs: data.gpuMjs };
            pipeline = await openPipeline(data.manifest, async path => data.assets[path],
                bytes => openSession(bytes, data.provider), ort.Tensor, webglEngineHost);
            checkContext();
            if (data.manifest.stages.some(stage => stage.type === 'onnx')) console.info(`Pipeline ONNX provider: ${data.provider}`);
            if (!lossReported) self.postMessage({ value: pipeline.targets });
        } else {
            checkContext();
            const value = await pipeline.process(data);
            checkContext();
            if (!lossReported) self.postMessage({ value });
        }
    } catch (error) {
        const phase = 'manifest' in data ? 'Could not initialize pipeline model' : 'Could not process pipeline frame';
        const message = contextLost() ? fallbackMarker + 'WebGL context lost' : errorMessage(error, phase);
        if (!lossReported) self.postMessage({ error: message, retryProvider: message.includes(fallbackMarker) });
    } finally {
        active = false;
    }
};
