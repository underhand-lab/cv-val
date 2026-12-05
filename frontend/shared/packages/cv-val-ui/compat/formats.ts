import { PoseData } from './pose/core/pose-data';
import { TrackBallData } from './track-ball/data/track-ball-data';
import { TrackBatData } from './track-bat/data/track-bat-data';

export const FORMATS = {
    pose: { extension: '.cvp', DataClass: PoseData },
    ball: { extension: '.cvbl', DataClass: TrackBallData },
    bat: { extension: '.cvbt', DataClass: TrackBatData },
};

export function getFormat(type: string) {
    return Object.hasOwn(FORMATS, type) ? FORMATS[type as keyof typeof FORMATS] : undefined;
}
