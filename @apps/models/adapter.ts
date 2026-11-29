import type { IDetector } from '@cv-val/core/detector/detector';
import { MediaPipePoseDetector } from '@apps/features/pose/core/pose-detector/mediapipe';
import { YOLOBallDetector } from '@apps/features/track-ball/detector/yolo';
import { YOLOBatDetector } from '@apps/features/track-bat/detector/yolo';

import { MODEL_ADAPTER_TYPES, type ModelAdapterRef, type ModelResultType } from '@shared/models/contract';

const adapters = {
    'mediapipe-pose': (url: string) => new MediaPipePoseDetector(url),
    'tfjs-yolo-ball': (url: string, weightUrl?: (name: string) => Promise<string>) => new YOLOBallDetector(url, 32, weightUrl),
    'onnx-yolo11-ball': (url: string) => new YOLOBallDetector(
        url, 32, undefined, async path => (await import('@apps/features/track-ball/detector/onnx')).loadOnnxBallGraph(path),
    ),
    'tfjs-yolo-bat': (url: string, weightUrl?: (name: string) => Promise<string>) => new YOLOBatDetector(url, 34, 5, weightUrl),
} satisfies Record<keyof typeof MODEL_ADAPTER_TYPES, (url: string, weightUrl?: (name: string) => Promise<string>) => ModelDetector>;

export type ModelDetector = IDetector & { dispose(): void | Promise<void> };

export function createModelDetector(
    model: { adapter: ModelAdapterRef; resultType: ModelResultType; entrypoint: string },
    resolveAsset: (entrypoint: string) => string,
    resolveWeight?: (name: string) => Promise<string>,
): ModelDetector {
    const { id, apiVersion } = model.adapter;
    const key = id as keyof typeof adapters;
    if (!Object.hasOwn(adapters, id) || apiVersion !== 1 || MODEL_ADAPTER_TYPES[key] !== model.resultType) {
        throw new Error(`Unsupported model adapter: ${id}@${apiVersion} (${model.resultType})`);
    }
    const url = resolveAsset(model.entrypoint);
    return adapters[key](url, resolveWeight);
}
