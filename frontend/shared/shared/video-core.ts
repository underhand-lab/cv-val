import type { PipelineResult } from '../../../backend/javascript/models/pipeline/result';

import type { VideoSessionMetadata } from '@backend/cv-val/core/video-session';
export type { VideoSessionMetadata } from '@backend/cv-val/core/video-session';

export interface VideoSessionInfo extends VideoSessionMetadata {
    id: string;
    complete: boolean;
    /** Frames already on disk, when frameCount covers the whole video before that. */
    savedFrames?: number;
    frameToken?: string;
    cacheDisabled?: boolean;
    error?: string;
}

export interface CoreAnalysisResult {
    results: unknown[];
    pipeline?: PipelineResult;
    analysisTools?: Record<string, Record<string, unknown>>;
    pluginErrors?: { id: string; error: string }[];
    sessionId?: string;
}

export interface VideoCore {
    video: {
        open(file: Blob): Promise<VideoSessionInfo>;
        wait(id: string): Promise<VideoSessionInfo>;
        info(id: string): Promise<VideoSessionInfo>;
        onUpdate(listener: (info: VideoSessionInfo) => void): () => void;
        frame?(id: string, index: number): Promise<Uint8Array | ImageBitmap>;
        frameTime?(id: string, index: number): Promise<number>;
        close(id: string): void;
        /** Cancels a frame request made through the frame protocol. */
        cancelFrame?(id: string, request: string): void;
        cancel(): void;
    };
    analysis: {
        runSession(id: string, type: string, model: string, disabledPlugins?: readonly string[]): Promise<CoreAnalysisResult>;
        cancel(): void;
        onProgress(listener: (current: number, provider?: 'webgpu' | 'webgl' | 'wasm') => void): () => void;
        onPluginStatus?(listener: (status: { id: string; state: string }) => void): () => void;
    };
}
