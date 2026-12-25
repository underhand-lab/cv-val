import { FilePathTarget, Mp4OutputFormat, Output, VideoSample, VideoSampleSource } from 'mediabunny';
import { registerMediabunnyServer } from '@mediabunny/server';

const width = 1920, height = 1080, fps = 60;
registerMediabunnyServer();

/** Writes a 1080p 60 fps H.264 video of moving blocks, so no sample file has to be stored. */
export async function createSampleVideo(file, frameCount) {
  const output = new Output({ format: new Mp4OutputFormat(), target: new FilePathTarget(file) });
  const source = new VideoSampleSource({ codec: 'avc', bitrate: 12_000_000, keyFrameInterval: 1 });
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();
  // A taller picture that scrolls: each frame only has to copy a different part of it.
  const luma = Buffer.alloc(width * height * 2);
  for (let y = 0; y < height * 2; y++) {
    for (let x = 0; x < width; x++) luma[y * width + x] = 40 + ((x >> 5) * 37 + (y % height >> 5) * 91) % 170 + (x * 7 + y * 13) % 11;
  }
  const pixels = Buffer.alloc(width * height * 3 / 2, 128);
  for (let index = 0; index < frameCount; index++) {
    const from = index * 4 % height * width;
    luma.copy(pixels, 0, from, from + width * height);
    const sample = new VideoSample(pixels, { format: 'I420', codedWidth: width, codedHeight: height, timestamp: index / fps, duration: 1 / fps });
    await source.add(sample);
    sample.close();
  }
  await output.finalize();
}
