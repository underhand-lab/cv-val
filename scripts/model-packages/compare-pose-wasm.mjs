import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const [packageDir, helper, rgbPath, columns, rows, toleranceArg] = process.argv.slice(2);
const width = Number(columns);
const height = Number(rows);
const tolerance = Number(toleranceArg);
if (!packageDir || !helper || !rgbPath || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
    width < 1 || height < 1 || !Number.isFinite(tolerance) || tolerance <= 0) {
  throw new Error('Usage: node scripts/model-packages/compare-pose-wasm.mjs <package-dir> <pose-helper> <rgb24> <width> <height> <absolute-tolerance>');
}

const pixels = await readFile(rgbPath);
assert.equal(pixels.length, width * height * 3);
const blank = Buffer.alloc(pixels.length);
const manifestSource = JSON.parse(await readFile(path.join(packageDir, 'manifest.json'), 'utf8'));
const variant = /^mediapipe-pose-(lite|full|heavy)$/.exec(manifestSource.id)?.[1];
assert.ok(variant, 'Expected a MediaPipe Pose Lite, Full or Heavy model ID');
const referenceTask = path.resolve(`public/external/models/mediapipe/pose_landmarker_${variant}.task`);
const reference = spawnSync(helper, [referenceTask, columns, rows], {
  input: Buffer.concat([Buffer.from('0\n'), pixels, Buffer.from('33\n'), pixels, Buffer.from('reset\n0\n'), blank]),
  timeout: 120_000,
  encoding: 'utf8',
});
if (reference.error || reference.status !== 0) throw reference.error ?? new Error(reference.stderr);
const [ready, ...referenceFrames] = reference.stdout.trim().split('\n').map(line => JSON.parse(line));
assert.equal(ready, null);
assert.equal(referenceFrames.length, 4);
assert.equal(referenceFrames[2], null);
assert.equal(referenceFrames[3], null);
assert.ok(referenceFrames[0] && referenceFrames[1], 'Pick an RGB frame where the reference detects a pose');

const temp = await mkdtemp(path.join(tmpdir(), 'cvval-pose-comparison-'));
try {
  const api = path.join(temp, 'api.mjs');
  const worker = path.join(temp, 'worker.mjs');
  const options = { bundle: true, platform: 'node', format: 'esm',
    banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" } };
  await Promise.all([
    build({ ...options, entryPoints: ['backend/javascript/packages/cv-val/cli/wasm/worker.ts'], outfile: worker }),
    build({ ...options, stdin: { resolveDir: process.cwd(), contents: `
      export { readWasmManifest } from './backend/javascript/models/shared/wasm/package';
      export { loadInstalledWasm } from './backend/javascript/models/shared/wasm/load-installed';
      export { runWasmModel } from './backend/javascript/models/shared/wasm/runner';
      export { createNodeWasmWorker } from './backend/javascript/packages/cv-val/cli/wasm/node';
      export { MEDIAPIPE_LANDMARK_NAMES } from './backend/javascript/models/shared/pose-landmarks';
    ` }, outfile: api }),
  ]);
  const { readWasmManifest, loadInstalledWasm, runWasmModel, createNodeWasmWorker, MEDIAPIPE_LANDMARK_NAMES } =
    await import(pathToFileURL(api).href);
  const names = Object.values(MEDIAPIPE_LANDMARK_NAMES);
  const manifest = readWasmManifest(manifestSource);
  assert.equal(manifest.resultType, 'pose');
  assert.equal(manifest.backend.reuse, 'reset');
  assert.ok(manifest.engine, 'A two-module package is required');
  const model = await loadInstalledWasm(manifest, async file => Uint8Array.from(await readFile(path.join(packageDir, file))));
  const started = performance.now();
  const session = await runWasmModel(model, () => createNodeWasmWorker(pathToFileURL(worker)));
  const initializationMs = performance.now() - started;
  const processFrame = (data, timestampMs) => session.process({ pixels: data, width, height, timestampMs });

  try {
    const firstFrameStart = performance.now();
    const first = await processFrame(pixels, 0);
    const firstFrameMs = performance.now() - firstFrameStart;
    const second = await processFrame(pixels, 33);
    await session.begin();
    assert.equal(await processFrame(blank, 0), null);
    const resetStart = performance.now();
    await session.begin();
    const resetMs = performance.now() - resetStart;
    assert.deepEqual(await processFrame(pixels, 0), first);
    assert.deepEqual(await processFrame(pixels, 33), second);
    const maxError = { points: 0, world: 0, scores: 0 };
    for (const [index, actual] of [first, second].entries()) {
      assert.ok(actual);
      assert.equal(actual.landmarks2dList.length, 1);
      for (const [part, joints] of [
        ['points', actual.landmarks2dList[0]], ['world', actual.landmarks3d], ['scores', actual.visibilityScoreList[0]],
      ]) {
        assert.deepEqual(Object.keys(joints).sort(), [...names].sort());
        assert.equal(referenceFrames[index][part].length, names.length);
        for (const [joint, name] of names.entries()) {
          const expected = [referenceFrames[index][part][joint]].flat();
          const observed = [joints[name]].flat();
          assert.equal(observed.length, expected.length);
          for (let axis = 0; axis < expected.length; axis++) {
            const error = Math.abs(observed[axis] - expected[axis]);
            assert.ok(error <= tolerance, `Frame ${index}, ${part}.${name}[${axis}]: ${error} > ${tolerance}`);
            maxError[part] = Math.max(maxError[part], error);
          }
        }
      }
    }
    console.log(JSON.stringify({ maxError, tolerance, initializationMs, firstFrameMs, resetMs,
      wasmMemoryBytes: await session.memoryBytes(),
      packageAssetBytes: manifest.files.reduce((bytes, file) => bytes + file.size, 0) }));
  } finally {
    await session.dispose();
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
