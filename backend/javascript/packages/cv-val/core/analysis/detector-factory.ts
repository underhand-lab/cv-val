import { IDetector } from '../detector/detector';
import { AnalysisFrame } from './frame-source';

export type DetectorKind = 'pose' | 'ball' | 'bat';

function box(frame: AnalysisFrame, scale: number) {
  const width = Math.round(frame.width * 0.08);
  const height = Math.round(frame.height * 0.08);
  const x = Math.round((frame.index + 1) * scale) % Math.max(1, frame.width - width);
  const y = Math.round((frame.index + 1) * scale * 0.7) % Math.max(1, frame.height - height);
  return { bbox: [x, y, width, height] as [number, number, number, number], x, y, width, height };
}

export class MockDetector implements IDetector {
  constructor(private kind: DetectorKind) {}

  async initialize(): Promise<void> {}

  async process(frame: AnalysisFrame): Promise<unknown> {
    if (this.kind === 'pose') {
      return {
        landmarks3d: {
          HIP: [0, 0, 0],
          SHOULDER: [0.1 + frame.index * 0.01, 0.5, 0],
          ANKLE: [0.05, -0.9, 0],
        },
        landmarks2dList: [{
          HIP: [frame.width / 2, frame.height / 2, 0],
          SHOULDER: [frame.width / 2, frame.height * 0.3, 0],
          ANKLE: [frame.width / 2, frame.height * 0.9, 0],
        }],
        visibilityScoreList: [{ HIP: 0.99, SHOULDER: 0.98, ANKLE: 0.97 }],
      };
    }

    if (this.kind === 'ball') {
      return [{ ...box(frame, 17), confidence: 0.9, classId: 0 }];
    }

    return [{
      ...box(frame, 23),
      confidence: 0.88,
      classId: 34,
      maskConfidenceMap: [[0.8, 0.8], [0.8, 0.8]],
    }];
  }
}

export class DetectorFactory {
  create(kind: DetectorKind, mode: 'mock'): IDetector {
    if (mode === 'mock') return new MockDetector(kind);
    return new MockDetector(kind);
  }
}
