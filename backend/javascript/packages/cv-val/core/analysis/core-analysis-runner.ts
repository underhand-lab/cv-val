import type { VideoMetadata } from '../types/video-metadata';
import { IDetector } from '../detector/detector';
import { DetectorKind } from './detector-factory';
import { FrameSourceAdapter } from './frame-source';

export interface AnalysisRunResult {
  type: DetectorKind;
  payload: Record<string, unknown>;
  metadata: VideoMetadata;
  frameCount: number;
}

export class CoreAnalysisRunner {
  constructor(
    private source: FrameSourceAdapter,
    private detector: IDetector,
    private type: DetectorKind,
  ) {}

  async run(): Promise<AnalysisRunResult> {
    const metadata = await this.source.metadata();
    await this.detector.initialize();

    const frames = [];
    for await (const frame of this.source.frames()) {
      frames.push(await this.detector.process(frame));
    }

    return {
      type: this.type,
      metadata,
      frameCount: frames.length,
      payload: this.toPayload(metadata, frames),
    };
  }

  private toPayload(metadata: VideoMetadata, frames: unknown[]): Record<string, unknown> {
    if (this.type === 'pose') {
      const poseFrames = frames as Array<{
        landmarks3d: unknown;
        landmarks2dList: unknown[];
        visibilityScoreList: unknown[];
      }>;
      return {
        metadata: [metadata],
        landmarks3d: poseFrames.map((frame) => frame.landmarks3d),
        landmarks2d: [poseFrames.map((frame) => frame.landmarks2dList[0] ?? null)],
        visibility: [poseFrames.map((frame) => frame.visibilityScoreList[0] ?? null)],
      };
    }

    if (this.type === 'ball') {
      return {
        metadata: [metadata],
        ballList: frames.map((candidates) => ({
          selectedIdx: Array.isArray(candidates) && candidates.length > 0 ? 0 : -1,
          candidates,
        })),
      };
    }

    return {
      metadata: [metadata],
      batList: frames.map((candidates) => ({
        selectedIdx: Array.isArray(candidates) && candidates.length > 0 ? 0 : -1,
        candidates,
      })),
    };
  }
}
