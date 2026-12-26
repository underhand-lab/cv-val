import type { VideoModulePlugin } from '@modules/VideoModule';
import { PoseVideoPlugin } from './video/PoseVideoPlugin';
import { GRFVideoPlugin } from './video/GRFVideoPlugin';
import { TrackBallVideoPlugin } from './video/TrackBallVideoPlugin';
import { TrackBatVideoPlugin } from './video/TrackBatVideoPlugin';

/** 영상 모듈의 내장 오버레이. 배열 순서대로 그리며 `type`을 관리 ID로 사용합니다. */
export const VIDEO_OVERLAYS: readonly VideoModulePlugin<any, any>[] = [
    new PoseVideoPlugin(),
    new GRFVideoPlugin(),
    new TrackBallVideoPlugin(),
    new TrackBatVideoPlugin(),
];
