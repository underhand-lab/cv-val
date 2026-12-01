import { alignmentToPoseRoi, detectPoseRoi } from './pose-detector-roi.mjs';
import { cropPoseInput, projectPoseAlignment, projectPoseLandmarks, projectRoi } from './pose-graph-geometry.mjs';

export function createPoseGraphTracker(runDetector, runLandmarks) {
  let nextRoi = null;
  let frameWidth;
  let frameHeight;

  return {
    reset() {
      nextRoi = null;
    },
    async process(rgb, width, height) {
      const trackedRoi = frameWidth === width && frameHeight === height ? nextRoi : null;
      frameWidth = width;
      frameHeight = height;
      nextRoi = null;
      let roi = trackedRoi;
      if (!roi) {
        const frame = { x: width / 2, y: height / 2, size: Math.max(width, height), rotation: 0 };
        const [boxes, logits] = await runDetector(cropPoseInput(rgb, width, height, frame, 224, true));
        roi = detectPoseRoi(boxes, logits, (x, y) => projectRoi(frame, x, y));
      }
      if (!roi) return null;
      const tensors = await runLandmarks(cropPoseInput(rgb, width, height, roi, 256));
      const pose = projectPoseLandmarks(tensors, roi, width, height);
      if (!pose) return null;
      nextRoi = alignmentToPoseRoi(...projectPoseAlignment(tensors, roi));
      return { roi, pose };
    },
  };
}
