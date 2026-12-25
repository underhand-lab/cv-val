import type { PipelineResult } from '@backend/pipeline/result';

import { bundledPluginIds, bundledPluginRoot } from './bundled-plugins';
import { disabledBundledItems } from '@apps/workspace/hooks/useBundledItems';

export async function runBrowserAnalysisPlugins(result: PipelineResult, fps: number, signal: AbortSignal, requested?: readonly string[]) {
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
            const disabled = requested ? [] : disabledBundledItems('plugins');
            const ids = (requested ?? bundledPluginIds).filter(id => !disabled.includes(id) && !Object.hasOwn(result.analysisTools ?? {}, id));
            worker.postMessage({ result, fps, pluginRoot, ids });
        });
    } finally {
        worker.terminate();
    }
}

function desktopPlugins() {
    return (window as Window & { api?: { plugins?: import('../../../../backend/javascript/models/shared/contract').DesktopPlugins } }).api?.plugins;
}

/** 지정한 플러그인만 실행한다. 사용자가 직접 요청한 실행이므로 꺼 둔 기본 플러그인도 실행한다. */
export async function runRequestedPlugins(result: PipelineResult, fps: number, ids: readonly string[], signal: AbortSignal) {
    const input = { ...result, analysisTools: undefined, pluginErrors: undefined };
    const api = desktopPlugins();
    if (!api?.runMissing) {
        const unknown = ids.filter(id => !bundledPluginIds.includes(id));
        if (unknown.length) throw new Error(`Plugin is not installed: ${unknown.join(', ')}`);
    }
    const { analysisTools, pluginErrors } = api?.runMissing
        ? await api.runMissing(JSON.stringify(input), fps, [], ids)
        : { analysisTools: await runBrowserAnalysisPlugins(input, fps, signal, ids), pluginErrors: undefined };
    if (pluginErrors?.length) throw new Error(pluginErrors.map(({ id, error }) => `${id}: ${error}`).join('\n'));
    const incompatible = ids.filter(id => !Object.hasOwn(analysisTools, id));
    if (incompatible.length) throw new Error(`Plugin is incompatible with this result: ${incompatible.join(', ')}`);
    return analysisTools;
}

export async function completeSavedAnalysis(result: PipelineResult, fps: number, signal: AbortSignal) {
    const api = desktopPlugins();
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
