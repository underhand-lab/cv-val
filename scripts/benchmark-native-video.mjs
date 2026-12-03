import assert from 'node:assert/strict';
import { mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const [input, executable, runtime, requested = '5'] = process.argv.slice(2);
const count = Number(requested);
if (!input || !executable || !runtime || !Number.isInteger(count) || count < 2 || count > 60) throw new Error('Expected video, service, runtime and 2–60 frames');
const temp = await mkdtemp(path.join(os.tmpdir(), 'cvval-native-video-'));
const bundle = path.resolve('out/cli/benchmark-native-video.mjs');
let client;
try {
  await build({ stdin: { resolveDir: process.cwd(), contents: `
    export { openVideoSource } from './backend/javascript/packages/cv-val/cli/native/video-source';
    export { analyzePipeline } from './backend/javascript/packages/cv-val/cli/pipeline/analyze';
    export { NativeAnalysis } from './frontend/desktop/electron/native-analysis';
  ` }, bundle: true, packages: 'external', platform: 'node', format: 'esm', outfile: bundle,
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
  const { openVideoSource, analyzePipeline, NativeAnalysis } = await import(pathToFileURL(bundle).href);
  const sourceStart = performance.now();
  const source = await openVideoSource(path.resolve(input), count);
  const cachePath = path.join(temp, 'frames');
  const pixels = await open(cachePath, 'w'), timestamps = await open(`${cachePath}.pts`, 'w');
  let written = 0;
  try {
    for await (const frame of source.frames) {
      const pts = Buffer.alloc(8); pts.writeDoubleLE(frame.timestampMs);
      await pixels.writeFile(frame.pixels); await timestamps.writeFile(pts); written++;
    }
  } finally { await pixels.close(); await timestamps.close(); source.close(); }
  assert.equal(written, count);
  await writeFile(`${cachePath}.end`, '{}');
  const decodeMs = performance.now() - sourceStart;
  const cache = { file: cachePath, video: { width: source.width, height: source.height, fps: source.fps, duration: source.duration, frameCount: count, backend: source.backend } };
  const root = path.resolve('public/external/models/v3/yolo11n-ball');
  const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
  const assets = Object.fromEntries(manifest.files.map(file => [file.path, path.join(root, file.path)]));
  const nodeStart = performance.now(), nodeProgress = [];
  const nodeResult = await analyzePipeline(path.resolve(input), manifest, assets, pathToFileURL(path.resolve('out/cli/pipeline-worker.mjs')),
    count, new AbortController().signal, cache, current => nodeProgress.push([current, performance.now() - nodeStart]));
  client = new NativeAnalysis(path.resolve(executable), path.resolve(runtime));
  const nativeStart = performance.now(), nativeProgress = [];
  const nativeResult = await client.run(root, cache, undefined, current => nativeProgress.push([current, performance.now() - nativeStart]));
  assert.equal(nativeResult.pipeline.frames.length, nodeResult.frames.length);
  let maxCoordinateError = 0;
  for (let i = 0; i < count; i++) {
    const a = nodeResult.frames[i], b = nativeResult.pipeline.frames[i];
    assert.equal(b.frameIndex, a.frameIndex);
    assert.equal(b.timestampUs, a.timestampUs);
    assert.equal(b.targets.ball.status, a.targets.ball.status);
    assert.equal(b.targets.ball.items.length, a.targets.ball.items.length);
    for (let j = 0; j < a.targets.ball.items.length; j++) {
      for (const field of ['x', 'y']) maxCoordinateError = Math.max(maxCoordinateError, Math.abs(a.targets.ball.items[j][field] - b.targets.ball.items[j][field]));
      assert.ok(Math.abs(a.targets.ball.items[j].confidence - b.targets.ball.items[j].confidence) < 0.01);
    }
  }
  assert.ok(maxCoordinateError < 1);
  console.log(JSON.stringify({ frames: count, width: source.width, height: source.height, decoder: source.backend,
    decodeMs, nodeProgress, nativeProgress, maxCoordinateError }, null, 2));
} finally {
  client?.close();
  await rm(bundle, { force: true });
  await rm(temp, { recursive: true, force: true });
}
