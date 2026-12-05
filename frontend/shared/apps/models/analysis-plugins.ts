import type { PipelineResult } from '@backend/pipeline/result';

import { bundledPluginIds, bundledPluginRoot } from './bundled-plugins';
import { disabledBundledItems } from '@apps/features/app/hooks/useBundledItems';

export async function runBrowserAnalysisPlugins(result: PipelineResult, fps: number, signal: AbortSignal) {
    signal.throwIfAborted();
    const worker = new Worker(new URL('./analysis-plugin-worker.ts', import.meta.url), { type: 'module' });
    try {
        return await new Promise<Record<string, Record<string, unknown>>>((resolve, reject) => {
            const timer = setTimeout(() => fail(new Error('Analysis plugin worker timed out')), 60_000);
            const abort = () => fail(signal.reason ?? new Error('Processing cancelled'));
            const cleanup = () => {
                clearTimeout(timer);
                signal.removeEventListener('abort', abort);
                worker.terminate();
            };
            const fail = (error: unknown) => { cleanup(); reject(error); };
            signal.addEventListener('abort', abort, { once: true });
            worker.onerror = event => fail(new Error(event.message || 'Analysis plugin worker failed'));
            worker.onmessage = ({ data }: MessageEvent<{ analysisTools?: Record<string, Record<string, unknown>>; error?: string }>) => {
                if (data.error || !data.analysisTools) return fail(new Error(data.error || 'Invalid plugin worker response'));
                cleanup();
                resolve(data.analysisTools);
            };
            const pluginRoot = bundledPluginRoot().href;
            const disabled = disabledBundledItems('plugins');
            worker.postMessage({ result, fps, pluginRoot, ids: bundledPluginIds.filter(id => !disabled.includes(id)) });
        });
    } finally {
        worker.terminate();
    }
}
