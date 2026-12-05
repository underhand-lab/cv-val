// media_pipe_pose_detector.js
import { 
    PoseLandmarker, 
    PoseLandmarkerResult,
    NormalizedLandmark,
    Landmark
} from "@mediapipe/tasks-vision";
import { Vector3 } from "@shared/lib/math/vector";
import { Landmarks3D, PoseDetectionResult } from "@cv-val-ui/compat/pose/types";

import { mediaPipeVisionFileset } from '@apps/common/mediapipe-fileset';
import { errorMessage } from '@shared/utils/error-message';
import { MEDIAPIPE_LANDMARK_NAMES } from '../../../../../../../../backend/javascript/models/shared/pose-landmarks';

export class MediaPipePoseDetector {
    private poseDetector: PoseLandmarker | undefined = undefined;
    private option: string;
    private frameIdx: number;

    constructor(option: string) {
        // 더 이상 내부 canvas가 필요하지 않습니다.
        this.option = option;
        this.frameIdx = 0;
    }

    async initialize(): Promise<void> {
        console.log("MediaPipe Pose 초기화 중...");
        console.log(this.option);
        try {
            const vision = await mediaPipeVisionFileset();

            this.poseDetector = await PoseLandmarker.createFromOptions(
                vision,
                {
                    baseOptions: { 
                        modelAssetPath: this.option,
                        delegate: "GPU" // GPU 가속을 사용하여 성능 및 정확도가 높은 모델 구동 지원
                    },
                    numPoses: 1, 
                    runningMode: "VIDEO", // ImageBitmap을 VIDEO 모드 타임스탬프와 함께 사용
                    minPoseDetectionConfidence: 0.3,
                    minTrackingConfidence: 0.3
                }
            );
        } catch (error) {
            console.error("PoseLandmarker 초기화 중 오류 발생:", error);
            if (error instanceof Event) {
                throw new Error(errorMessage(error, 'Could not load MediaPipe Pose runtime or model'), { cause: error });
            }
            throw error;
        }
    }

    /**
     * @param {ImageBitmap} image - 입력 이미지 비트맵
     */
    dispose(): void {
        this.poseDetector?.close();
        this.poseDetector = undefined;
    }

    async process(image: ImageBitmap): Promise<PoseDetectionResult | null> {
        if (!this.poseDetector) {
            console.error('PoseLandmarker가 초기화되지 않았습니다.');
            return null;
        }

        // [수정 포인트] canvas에 그리지 않고 ImageBitmap을 직접 전달합니다.
        // detectForVideo(imageSource, timestamp)
        const results: PoseLandmarkerResult = await this.poseDetector.detectForVideo(image, this.frameIdx);

        // 프레임 인덱스(타임스탬프 대용) 증가
        this.frameIdx++;

        if (results.landmarks && results.landmarks.length > 0) {
            const landmarks2d = results.landmarks[0].map((l: NormalizedLandmark) => [l.x, l.y, l.z] as Vector3);
            const landmarks3d = results.worldLandmarks[0].map((l: Landmark) => [l.x, -l.y, l.z] as Vector3);
            const visibilityScores = results.landmarks[0].map((l: NormalizedLandmark) => l.visibility || 0);

            return {
                landmarks3d: this._arrayToDict(landmarks3d),
                landmarks2dList: [this._arrayToDict(landmarks2d)], // 이전 인터페이스 유지
                visibilityScoreList: [this._arrayToDict(visibilityScores)],
            };
        }

        return null;
    }

    private _arrayToDict<T>(arr: T[]): Record<string, T> | null {
        if (!arr) return null;
        const result: Record<string, T> = {};
        for (let i = 0; i < arr.length; i++) {
            const landmarkName = MEDIAPIPE_LANDMARK_NAMES[i];
            result[landmarkName] = arr[i];
        }
        return result;
    }
}