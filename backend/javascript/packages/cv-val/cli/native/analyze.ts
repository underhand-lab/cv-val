import type { ModelCache } from './model-cache';
import type { FrameCache } from './frame-cache';
import { analyzeFrames } from './analyze-frames';
import { CliException } from '../schema/errors';

export function analyzeLegacy(
  inputPath: string, id: string, adapter: string, entrypoint: string,
  limit?: number, signal?: AbortSignal, progress?: (current: number) => void, cache?: FrameCache, models?: ModelCache,
) {
  return analyzeFrames(inputPath, id, async (width, height) => {
    switch (adapter) {
      case 'mediapipe-pose':
        if (!models) return (await import('./pose')).createPose(entrypoint, width, height, signal);
        return models.acquire(JSON.stringify([adapter, entrypoint, width, height]), async () =>
          (await import('./pose')).createPose(entrypoint, width, height));
      case 'tfjs-yolo-ball':
      case 'tfjs-yolo-bat':
      case 'onnx-yolo11-ball': {
        const create = async () => (await import('./yolo')).createYolo(entrypoint, adapter === 'tfjs-yolo-bat', adapter === 'onnx-yolo11-ball');
        return models ? models.acquire(JSON.stringify([adapter, entrypoint]), create) : create();
      }
      default:
        throw new CliException('UNSUPPORTED_MODEL', `Unsupported desktop adapter: ${adapter}`);
    }
  }, limit, signal, progress, cache);
}
