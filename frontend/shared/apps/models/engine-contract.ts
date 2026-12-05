import type { PoseDetectionResult } from '@cv-val-ui/compat/pose/types';
import type { BallEngineCandidate, BatDetectedObject } from '@backend/cv-val/detectors/types';

export interface EngineResults {
    pose: PoseDetectionResult | null;
    ball: BallEngineCandidate[];
    bat: BatDetectedObject[];
}
