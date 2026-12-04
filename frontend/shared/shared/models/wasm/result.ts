import type { ModelResultType } from '../contract';

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const confidence = (value: unknown): value is number => finite(value) && value >= 0 && value <= 1;
const tuple = (value: unknown, size: number): value is number[] =>
  Array.isArray(value) && value.length === size && value.every(finite);
const joints = (value: unknown) => record(value) && Object.values(value).every(point => tuple(point, 3));

export function checkResult(result: unknown, type: ModelResultType, width: number, height: number) {
  if (type === 'pose') {
    if (result === null) return;
    if (record(result) && (result.landmarks3d === null || joints(result.landmarks3d)) &&
        Array.isArray(result.landmarks2dList) && Array.isArray(result.visibilityScoreList) &&
        result.landmarks2dList.length > 0 && result.landmarks2dList.length === result.visibilityScoreList.length &&
        result.landmarks2dList.every((points, index) => {
          const scores = (result.visibilityScoreList as unknown[])[index];
          return joints(points) && record(scores) && Object.keys(points).length === Object.keys(scores).length &&
            Object.keys(points).every(name => Object.hasOwn(scores, name) && confidence(scores[name]));
        })) return;
    throw new Error('Invalid Wasm pose result');
  }
  let previous = 1;
  if (Array.isArray(result) && result.every(candidate => {
    if (!record(candidate) || !tuple(candidate.bbox, 4) || !confidence(candidate.confidence) ||
        candidate.confidence > previous || (candidate.classId !== undefined &&
          (!Number.isSafeInteger(candidate.classId) || Number(candidate.classId) < 0))) return false;
    previous = candidate.confidence;
    const [x, y, w, h] = candidate.bbox;
    if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > width || y + h > height) return false;
    const mask = candidate.maskConfidenceMap;
    if (mask === undefined) return true;
    return type === 'bat' && Array.isArray(mask) && mask.length > 0 &&
      Array.isArray(mask[0]) && mask[0].length > 0 &&
      mask.every(row => Array.isArray(row) && row.length === mask[0].length && row.every(confidence));
  })) return;
  throw new Error(`Invalid Wasm ${type} result`);
}
