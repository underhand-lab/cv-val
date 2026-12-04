import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const [framePath, outputPath] = process.argv.slice(2);
if (!framePath || !outputPath) throw new Error('Expected RGB frame and Rust output');
const bundle = path.resolve('out/cli/verify-wasm-backend-parity.mjs');
try {
  await build({ entryPoints: ['./backend/javascript/models/pipeline/wasm-backend.ts'], bundle: true, packages: 'external', platform: 'node', format: 'esm', outfile: bundle,
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
  const { openWasmBackend } = await import(pathToFileURL(bundle).href);
  const root = path.resolve('public/external/models/v3/mediapipe-pose-lite');
  const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
  const load = async name => Uint8Array.from(await readFile(path.join(root, name)));
  const run = await openWasmBackend('assets/pose/manifest.json', manifest.files, load);
  const frame = { pixels: Uint8Array.from(await readFile(framePath)), width: 1080, height: 1920, frameIndex: 0, timestampUs: 0 };
  const expected = run(frame);
  const actual = JSON.parse(await readFile(outputPath, 'utf8'));
  const observed = actual.items;
  assert.equal(actual.status, expected.status);
  assert.equal(expected.items.length, observed.length);
  assert.ok(observed.length > 0, 'Frame must contain a detected person');
  let maxError = 0, joints = 0;
  for (let i = 0; i < observed.length; i++) {
    for (const [name, point] of Object.entries(observed[i].joints)) {
      const target = expected.items[i].joints[name];
      assert.ok(target);
      maxError = Math.max(maxError, Math.abs(target.x - point.x), Math.abs(target.y - point.y));
      joints++;
    }
  }
  assert.ok(maxError < 1, `Maximum coordinate difference ${maxError}px`);
  console.log(JSON.stringify({ persons: observed.length, joints, maxCoordinateError: maxError }));
} finally { await rm(bundle, { force: true }); }
