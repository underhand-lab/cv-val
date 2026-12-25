import type { CVValData } from '@backend/cv-val/core/data/cvval-data';
import type { VideoCore } from '@shared/video-core';
import { disabledBundledItems } from './useBundledItems';

export function enabledPluginResults(results?: Record<string, Record<string, unknown>>) {
  if (!results) return undefined;
  const excluded = new Set(disabledBundledItems('plugins'));
  return Object.fromEntries(Object.entries(results).filter(([id]) => !excluded.has(id)));
}

interface WorkspaceAnalysisOptions {
  core: VideoCore;
  session: { id: string; diskProtocol: boolean };
  modelKey: string;
  data: CVValData;
  currentSessionId(): string | undefined;
  report: Parameters<VideoCore['analysis']['onProgress']>[0];
  reportSaving(frameCount: number): void;
  setPluginErrors(errors: { id: string; error: string }[]): void;
}

export async function runWorkspaceAnalysis({
  core, session, modelKey, data, currentSessionId, report, reportSaving, setPluginErrors,
}: WorkspaceAnalysisOptions) {
  const detach = core.analysis.onProgress(report);
  const detachVideo = core.video.onUpdate(latest => {
    if (session.diskProtocol && latest.id === session.id && !latest.complete) reportSaving(latest.savedFrames ?? latest.frameCount);
  });
  try {
    const metadata = data.getVideoMetadata(0);
    if (session.diskProtocol && metadata?.decoding) {
      reportSaving(typeof metadata.savedFrames === 'number' ? metadata.savedFrames : data.getFrameCnt());
    }
    const result = await core.analysis.runSession(session.id, 'pipeline', modelKey, disabledBundledItems('plugins'));
    if (result.sessionId !== session.id || currentSessionId() !== session.id) {
      throw new Error('Analysis result belongs to a different video session');
    }
    setPluginErrors(result.pluginErrors ?? []);
    await data.waitForVideo?.();
    return {
      ...result,
      analysisTools: enabledPluginResults(result.analysisTools),
      pipeline: result.pipeline && { ...result.pipeline, analysisTools: enabledPluginResults(result.pipeline.analysisTools) },
    };
  } finally {
    detach();
    detachVideo();
  }
}
