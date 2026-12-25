import { completeSavedAnalysis } from '@apps/browser-analysis/analysis-plugins';
import { PIPELINE_RESULT_LIMIT, readPipelineResult, type PipelineResult } from '@backend/pipeline/result';

export function encodePrimaryResult(result: PipelineResult | null): string | undefined {
    if (!result) return undefined;
    const { schemaVersion, packageId, packageVersion, targets, frames } = result;
    const text = JSON.stringify({ schemaVersion, packageId, packageVersion, targets, frames });
    if (new TextEncoder().encode(text).byteLength > PIPELINE_RESULT_LIMIT) throw new Error('Pipeline result exceeds size limit');
    return text;
}

export function pipelineFps(pipeline: PipelineResult, fps?: number): number {
    if (fps && fps > 0 && Number.isFinite(fps)) return fps;
    const first = pipeline.frames[0]?.timestampUs;
    const last = pipeline.frames.at(-1)?.timestampUs;
    return first !== undefined && last !== undefined && last > first
        ? ((pipeline.frames.length - 1) * 1_000_000) / (last - first) : 30;
}

export async function restoreSavedPipeline(source: string, saved: PipelineResult['analysisTools'],
    fps: number | undefined, signal: AbortSignal): Promise<PipelineResult> {
    const pipeline = await readPipelineResult(source);
    pipeline.analysisTools = { ...pipeline.analysisTools, ...saved };
    try {
        return await completeSavedAnalysis(pipeline, pipelineFps(pipeline, fps), signal);
    } catch (error) {
        signal.throwIfAborted();
        return { ...pipeline, pluginErrors: [
            ...(pipeline.pluginErrors ?? []),
            { id: 'saved-result', error: error instanceof Error ? error.message : String(error) },
        ] };
    }
}
