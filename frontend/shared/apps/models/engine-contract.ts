import type { PoseDetectionResult } from '@apps/features/pose/types';
import type { DetectedObject } from '@apps/features/track-ball/types';
import type { BatDetectedObject } from '@apps/features/track-bat/types';
import type { MODEL_ADAPTER_TYPES, ModelResultType } from '@shared/models/contract';

export type BallEngineCandidate = Pick<DetectedObject, 'bbox' | 'confidence' | 'classId'>
    & Partial<Pick<DetectedObject, 'x' | 'y' | 'width' | 'height'>>;

export interface EngineResults {
    pose: PoseDetectionResult | null;
    ball: BallEngineCandidate[];
    bat: BatDetectedObject[];
}

export interface AnalysisEngine<Result extends ModelResultType> {
    initialize(): Promise<void>;
    process(image: ImageBitmap): Promise<EngineResults[Result]>;
    dispose(): void | Promise<void>;
}

type AdapterTypes = typeof MODEL_ADAPTER_TYPES;

export type AnalysisEngineFactories = {
    [Id in keyof AdapterTypes]: (
        url: string,
        weightUrl?: (name: string) => Promise<string>,
    ) => AnalysisEngine<AdapterTypes[Id]>;
};
