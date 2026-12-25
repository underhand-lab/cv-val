import { Capacitor } from '@capacitor/core';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import mjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import gpuWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import gpuMjs from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import type { PipelineRequest } from './pipeline-worker';
import { getModelStorage } from '../models/desktop';
import { PIPELINE_RESULT_LIMIT, validatePipelineResult, type PipelineResult } from '@backend/pipeline/result';
import { readWasmStagePackage } from '@backend/pipeline/wasm-backend';
import { nativeOnlyFiles } from '../../../../backend/javascript/models/shared/wasm/package';
import { runBrowserAnalysisPlugins } from './analysis-plugins';

type AnalysisFrame = { timestampMs: number } & ({ bitmap: ImageBitmap } | { rgb: Uint8Array<ArrayBuffer>; width: number; height: number });
type FrameReader = (index: number) => Promise<AnalysisFrame | undefined>;

export async function runBrowserPipeline(
    model: string,
    frameAt: FrameReader,
    report: (current: number, provider: 'webgpu' | 'webgl' | 'wasm') => void,
    signal: AbortSignal,
): Promise<PipelineResult> {
    const providers = ['webgpu', 'webgl', 'wasm'] as const;
    for (let index = 0; index < providers.length; index++) {
        const provider = providers[index];
        try {
            return await runPipeline(model, frameAt, report, signal, provider);
        } catch (error) {
            if (!(error instanceof ProviderRetryError) || index === providers.length - 1) throw error;
            signal.throwIfAborted();
            console.info(`${provider} inference unavailable; restarting with ${providers[index + 1]}:`, error.message);
        }
    }
    throw new Error('No ONNX execution provider available');
}

class ProviderRetryError extends Error {}

async function runPipeline(
    model: string,
    frameAt: FrameReader,
    report: (current: number, provider: 'webgpu' | 'webgl' | 'wasm') => void,
    signal: AbortSignal,
    provider: 'webgpu' | 'webgl' | 'wasm',
): Promise<PipelineResult> {
    signal.throwIfAborted();
    const lease = await getModelStorage().acquire(model, { signal });
    let worker: Worker | undefined;
    try {
        const manifest = lease?.model.pipeline;
        if (!lease || !manifest) throw new Error('Model is not an installed pipeline package');
        report(0, provider);
        const paths = new Set(Object.values(manifest.targets).map(target => target.schema));
        for (const stage of manifest.stages) {
            if (stage.type === 'onnx') {
                paths.add(stage.model);
                stage.modelParts?.forEach(path => paths.add(path));
            }
            if (stage.type === 'wasm') paths.add(stage.module);
            if (stage.type === 'wasm-backend') {
                const { manifest: nested, root } = await readWasmStagePackage(stage.package, manifest.files, async path => {
                    const response = await fetch(lease.asset(path), { signal });
                    if (!response.ok) throw new Error(`Could not read pipeline asset ${path}: HTTP ${response.status}`);
                    return response.text();
                });
                const skipped = nativeOnlyFiles(nested);
                paths.add(stage.package);
                for (const file of nested.files) if (!skipped.has(file.path)) paths.add(root + file.path);
            }
        }
        const assets: Record<string, Uint8Array<ArrayBuffer>> = Object.create(null);
        for (const path of paths) {
            const response = await fetch(lease.asset(path), { signal });
            if (!response.ok) throw new Error(`Could not read pipeline asset ${path}: HTTP ${response.status}`);
            assets[path] = new Uint8Array(await response.arrayBuffer());
        }
        signal.throwIfAborted();
        const active = worker = Capacitor.isNativePlatform()
            ? new (await import('./pipeline-worker.ts?worker&inline')).default()
            : new Worker(new URL('./pipeline-worker.ts', import.meta.url), { type: 'module' });
        function exchange<T>(request: PipelineRequest, transfer: ArrayBuffer[]): Promise<T> {
            signal.throwIfAborted();
            return new Promise((resolve, reject) => {
                const timer = setTimeout(() => fail(new Error('Pipeline worker timed out')), 60_000);
                const abort = () => fail(signal.reason);
                function cleanup() {
                    clearTimeout(timer);
                    signal.removeEventListener('abort', abort);
                    active.onmessage = active.onerror = active.onmessageerror = null;
                }
                function fail(error: unknown) { cleanup(); reject(error); }
                signal.addEventListener('abort', abort, { once: true });
                active.onerror = event => {
                    const detail = event.message || (event.error instanceof Error ? event.error.message : '');
                    const location = event.filename ? ` (${event.filename}:${event.lineno}:${event.colno})` : '';
                    fail(new Error(`Pipeline worker failed${detail ? `: ${detail}` : ''}${location}`));
                };
                active.onmessageerror = () => fail(new Error('Could not read pipeline worker response'));
                active.onmessage = ({ data }) => {
                    if (data.error) return fail(data.retryProvider && provider !== 'wasm' ? new ProviderRetryError(data.error) : new Error(data.error));
                    cleanup();
                    resolve(data.value);
                };
                try { active.postMessage(request, transfer); } catch (error) { fail(error); }
            });
        }
        const targets = await exchange<PipelineResult['targets']>({
            manifest, assets, wasm: new URL(wasm, document.baseURI).href, mjs: new URL(mjs, document.baseURI).href,
            gpuWasm: new URL(gpuWasm, document.baseURI).href, gpuMjs: new URL(gpuMjs, document.baseURI).href, provider,
        }, Object.values(assets).map(bytes => bytes.buffer));
        const result: PipelineResult = { schemaVersion: 1, packageId: manifest.id, packageVersion: manifest.version, targets, frames: [] };
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('Could not open video pixel reader');
        const encoder = new TextEncoder();
        let origin: number | undefined;
        let resultBytes = 0;
        for (let frameIndex = 0; ; frameIndex++) {
            const frame = await frameAt(frameIndex);
            signal.throwIfAborted();
            if (!frame) break;
            const { width, height } = 'rgb' in frame ? frame : frame.bitmap;
            let pixels: Uint8Array<ArrayBuffer>;
            if ('rgb' in frame) {
                pixels = frame.rgb;
            } else {
                if (canvas.width !== width || canvas.height !== height) {
                    canvas.width = width;
                    canvas.height = height;
                }
                context.clearRect(0, 0, width, height);
                context.drawImage(frame.bitmap, 0, 0);
                const rgba = context.getImageData(0, 0, width, height).data;
                pixels = new Uint8Array(width * height * 3);
                for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
                    pixels[j] = rgba[i]; pixels[j + 1] = rgba[i + 1]; pixels[j + 2] = rgba[i + 2];
                }
            }
            origin ??= frame.timestampMs;
            const timestampUs = Math.round((frame.timestampMs - origin) * 1000);
            const targets = await exchange<PipelineResult['frames'][number]['targets']>(
                { frameIndex, timestampUs, width, height, pixels }, [pixels.buffer]);
            const observation = { frameIndex, timestampUs, targets };
            resultBytes += encoder.encode(JSON.stringify(observation)).byteLength;
            if (resultBytes > PIPELINE_RESULT_LIMIT) throw new Error('Pipeline result exceeds size limit');
            result.frames.push(observation);
            report(result.frames.length, provider);
        }
        if (!result.frames.length) throw new Error('Video contains no frames');
        validatePipelineResult(result, manifest, new Map(Object.entries(targets)));
        signal.throwIfAborted();
        const deltas = result.frames.slice(1).map((frame, index) => frame.timestampUs - result.frames[index].timestampUs).filter(delta => delta > 0);
        const fps = deltas.length ? 1_000_000 / (deltas.reduce((sum, delta) => sum + delta, 0) / deltas.length) : 30;
        const { analysisTools, pluginErrors } = await runBrowserAnalysisPlugins(result, fps, signal);
        signal.throwIfAborted();
        result.analysisTools = analysisTools;
        result.pluginErrors = pluginErrors;
        return result;
    } finally {
        worker?.terminate();
        await lease?.release();
    }
}
