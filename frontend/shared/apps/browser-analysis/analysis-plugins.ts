import type { PipelineResult } from '@backend/pipeline/result';
import type { DesktopPlugins, PluginResultsUpdate } from '../../../../backend/javascript/models/shared/contract';

import { bundledPluginIds, bundledPluginRoot } from './bundled-plugins';
import { disabledBundledItems } from '@apps/workspace/hooks/useBundledItems';

type PluginResults = Required<Pick<PluginResultsUpdate, 'analysisTools' | 'pluginErrors'>>;
type PluginMessage = { done: true } | { done?: false; id: string; output?: Record<string, unknown>; error?: string };

/** 실패한 플러그인은 `pluginErrors`에 남기고 나머지 결과는 유지한다. 취소하면 결과를 반환하지 않는다. */
export async function runBrowserAnalysisPlugins(result: PipelineResult, fps: number, signal: AbortSignal, requested?: readonly string[]): Promise<PluginResults> {
    signal.throwIfAborted();
    const disabled = requested ? [] : disabledBundledItems('plugins');
    const ids = (requested ?? bundledPluginIds).filter(id => !disabled.includes(id) && !Object.hasOwn(result.analysisTools ?? {}, id));
    const pending = new Set(ids);
    const analysisTools: PluginResults['analysisTools'] = {};
    const pluginErrors: PluginResults['pluginErrors'] = [];
    const worker = new Worker(new URL('./analysis-plugin-worker.ts', import.meta.url), { type: 'module' });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abort = () => {};
    try {
        await new Promise<void>((resolve, reject) => {
            const stop = (error: string) => {
                for (const id of pending) pluginErrors.push({ id, error });
                resolve();
            };
            timer = setTimeout(() => stop('Analysis plugin worker timed out'), 60_000);
            abort = () => reject(signal.reason ?? new Error('Processing cancelled'));
            signal.addEventListener('abort', abort, { once: true });
            worker.onerror = event => stop(event.message || 'Analysis plugin worker failed');
            worker.onmessage = ({ data }: MessageEvent<PluginMessage>) => {
                if (data.done) return resolve();
                pending.delete(data.id);
                if (data.error) pluginErrors.push({ id: data.id, error: data.error });
                else if (data.output) analysisTools[data.id] = data.output;
            };
            worker.postMessage({ result, fps, pluginRoot: bundledPluginRoot().href, ids });
        });
        return { analysisTools, pluginErrors };
    } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        worker.terminate();
    }
}

function desktopPlugins() {
    return (window as Window & { api?: { plugins?: DesktopPlugins } }).api?.plugins;
}

/** 지정한 플러그인만 실행한다. 사용자가 직접 요청한 실행이므로 꺼 둔 기본 플러그인도 실행한다. */
export async function runRequestedPlugins(result: PipelineResult, fps: number, ids: readonly string[], signal: AbortSignal): Promise<PluginResults> {
    const input = { ...result, analysisTools: undefined, pluginErrors: undefined };
    const api = desktopPlugins();
    if (!api?.runMissing) {
        const unknown = ids.filter(id => !bundledPluginIds.includes(id));
        if (unknown.length) throw new Error(`Plugin is not installed: ${unknown.join(', ')}`);
    }
    const { analysisTools, pluginErrors = [] } = api?.runMissing
        ? await api.runMissing(JSON.stringify(input), fps, [], ids)
        : await runBrowserAnalysisPlugins(input, fps, signal, ids);
    const settled = new Set([...Object.keys(analysisTools), ...pluginErrors.map(({ id }) => id)]);
    const incompatible = ids.filter(id => !settled.has(id))
        .map(id => ({ id, error: 'Plugin is incompatible with this result' }));
    return { analysisTools, pluginErrors: [...pluginErrors, ...incompatible] };
}

export async function completeSavedAnalysis(result: PipelineResult, fps: number, signal: AbortSignal) {
    const api = desktopPlugins();
    const missing = api?.runMissing
        ? await api.runMissing(JSON.stringify(result), fps, disabledBundledItems('plugins'))
        : await runBrowserAnalysisPlugins(result, fps, signal);
    signal.throwIfAborted();
    const analysisTools = { ...missing.analysisTools, ...result.analysisTools };
    const errors = new Map([...(result.pluginErrors ?? []), ...(missing.pluginErrors ?? [])]
        .map(error => [error.id, error]));
    const pluginErrors = [...errors.values()].filter(error => !Object.hasOwn(analysisTools, error.id));
    return { ...result, analysisTools, pluginErrors };
}
