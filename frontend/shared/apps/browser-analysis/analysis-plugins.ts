import type { PipelineResult } from '@backend/pipeline/result';

import { bundledPluginIds, bundledPluginRoot } from './bundled-plugins';
import { disabledBundledItems } from '@apps/workspace/hooks/useBundledItems';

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
            worker.postMessage({ result, fps, pluginRoot, ids: bundledPluginIds.filter(id => !disabled.includes(id) && !Object.hasOwn(result.analysisTools ?? {}, id)) });
        });
    } finally {
        worker.terminate();
    }
}

export async function completeSavedAnalysis(result: PipelineResult, fps: number, signal: AbortSignal) {
    const api = (window as Window & { api?: { plugins?: import('../../../../backend/javascript/models/shared/contract').DesktopPlugins } }).api?.plugins;
    const missing = api?.runMissing
        ? await api.runMissing(JSON.stringify(result), fps, disabledBundledItems('plugins'))
        : { analysisTools: await runBrowserAnalysisPlugins(result, fps, signal), pluginErrors: undefined };
    signal.throwIfAborted();
    const analysisTools = { ...missing.analysisTools, ...result.analysisTools };
    const errors = new Map([...(result.pluginErrors ?? []), ...(missing.pluginErrors ?? [])]
        .map(error => [error.id, error]));
    const pluginErrors = [...errors.values()].filter(error => !Object.hasOwn(analysisTools, error.id));
    return { ...result, analysisTools, pluginErrors };
}
