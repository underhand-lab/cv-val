import { analyzeFrames } from './analyze-frames';
import { CliException } from '../schema/errors';

export function analyzeLegacy(
  inputPath: string, id: string, adapter: string, entrypoint: string,
  limit?: number, signal?: AbortSignal, progress?: (current: number) => void,
) {
  return analyzeFrames(inputPath, id, async (width, height) => {
    switch (adapter) {
      case 'mediapipe-pose':
        return (await import('./pose')).createPose(entrypoint, width, height, signal);
      case 'tfjs-yolo-ball':
      case 'tfjs-yolo-bat':
      case 'onnx-yolo11-ball':
        return (await import('./yolo')).createYolo(entrypoint, adapter === 'tfjs-yolo-bat', adapter === 'onnx-yolo11-ball');
      default:
        throw new CliException('UNSUPPORTED_MODEL', `Unsupported desktop adapter: ${adapter}`);
    }
  }, limit, signal, progress);
}
