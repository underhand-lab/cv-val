import type { CoreAnalysisResult, VideoSessionInfo } from '../../shared/shared/video-core';

export const videoIpc = {
  open: 'video:open',
  wait: 'video:wait',
  info: 'video:info',
  update: 'video:update',
  frameTime: 'video:frame-time',
  close: 'video:close',
  cancel: 'video:cancel',
  cancelFrame: 'video:cancel-frame',
  run: 'analysis:run',
  cancelAnalysis: 'analysis:cancel',
  progress: 'analysis:progress',
  pluginStatus: 'analysis:plugin-status',
} as const;

export type VideoSource = string | Uint8Array;
type AnalysisInput = VideoSource | { sessionId: string };

interface VideoRequests {
  [videoIpc.open]: (source: VideoSource) => VideoSessionInfo;
  [videoIpc.wait]: (id: string) => VideoSessionInfo;
  [videoIpc.info]: (id: string) => VideoSessionInfo;
  [videoIpc.frameTime]: (id: string, index: number) => number;
  [videoIpc.run]: (input: AnalysisInput, type: string, model: string, disabledPlugins?: readonly string[]) => CoreAnalysisResult;
}

export type VideoRequest = keyof VideoRequests;
export type VideoArguments<K extends VideoRequest> = Parameters<VideoRequests[K]>;
export type VideoReply<K extends VideoRequest> = ReturnType<VideoRequests[K]>;

export interface VideoEvents {
  [videoIpc.update]: VideoSessionInfo;
  [videoIpc.progress]: number;
  [videoIpc.pluginStatus]: { id: string; state: string };
}
