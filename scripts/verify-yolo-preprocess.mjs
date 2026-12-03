import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const [ball, bat] = process.argv.slice(2);
if (!ball || !bat) throw new Error('Expected ball and bat Wasm paths');
const temp = await mkdtemp(path.join(tmpdir(), 'cvval-preprocess-'));
try {
  const bundle = path.join(temp, 'stage.mjs');
  await build({ entryPoints: ['./backend/javascript/models/pipeline/binary-stage.ts'], bundle: true, platform: 'node', format: 'esm', outfile: bundle,
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
  const { openBinaryStage, encodeStageFrame } = await import(pathToFileURL(bundle).href);
  class Tensor { constructor(type, data, dims) { Object.assign(this, { type, data, dims }); } }
  for (const [filename, centered] of [[ball, false], [bat, true]]) {
    const process = await openBinaryStage(Uint8Array.from(await readFile(filename)), ['tensor', 'transform'], Tensor);
    for (const [width, height] of [[4, 2], [3, 4], [5, 5]]) {
      const pixels = Uint8Array.from({ length: width * height * 3 }, (_, i) => (i * 37) % 256);
      const [tensor, transform] = process([encodeStageFrame({ width, height, pixels })], new Set());
      const side = Math.max(width, height), leftPad = centered ? (side - width) / 2 : 0, topPad = centered ? (side - height) / 2 : 0;
      assert.deepEqual([...transform], [width, height, 640, 640, side, side]);
      assert.deepEqual(tensor.dims, [1, 640, 640, 3]);
      const pixel = (x, y, c) => x >= 0 && y >= 0 && x < width && y < height ? pixels[(y * width + x) * 3 + c] : 0;
      for (let y = 0; y < 640; y++) {
        const row = y * side / 640 - topPad, top = Math.floor(row), bottom = Math.min(top + 1, side - 1), fy = row - top;
        for (let x = 0; x < 640; x++) {
          const column = x * side / 640 - leftPad, left = Math.floor(column), right = Math.min(left + 1, side - 1), fx = column - left;
          for (let c = 0; c < 3; c++) {
            const a = pixel(left, top, c) * (1 - fx) + pixel(right, top, c) * fx;
            const b = pixel(left, bottom, c) * (1 - fx) + pixel(right, bottom, c) * fx;
            assert.ok(Math.abs(tensor.data[(y * 640 + x) * 3 + c] - (a * (1 - fy) + b * fy) / 255) < 1e-6);
          }
        }
      }
    }
  }
  console.log('Package preprocessing matches existing behavior');
} finally { await rm(temp, { recursive: true, force: true }); }
