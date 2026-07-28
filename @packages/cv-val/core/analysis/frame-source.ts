import type { VideoMetadata } from '../types/video-metadata';

export interface AnalysisFrame {
  index: number;
  timestampMs: number;
  width: number;
  height: number;
}

export interface FrameSourceAdapter {
  metadata(): Promise<VideoMetadata>;
  frames(): AsyncIterable<AnalysisFrame>;
}

export class MockFrameSourceAdapter implements FrameSourceAdapter {
  constructor(
    private frameCount = 3,
    private width = 640,
    private height = 480,
    private fps = 30,
  ) {}

  async metadata(): Promise<VideoMetadata> {
    return {
      fps: this.fps,
      width: this.width,
      height: this.height,
      duration: this.frameCount / this.fps,
      source: 'mock',
      frameCount: this.frameCount,
    };
  }

  async *frames(): AsyncIterable<AnalysisFrame> {
    for (let index = 0; index < this.frameCount; index += 1) {
      yield {
        index,
        timestampMs: Math.round((index / this.fps) * 1000),
        width: this.width,
        height: this.height,
      };
    }
  }
}
