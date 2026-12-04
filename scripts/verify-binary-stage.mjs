import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const directory = await mkdtemp(path.join(tmpdir(), 'cvval-binary-stage-'));
try {
  const bundle = path.join(directory, 'stage.mjs');
  await build({ entryPoints: ['./backend/javascript/models/pipeline/binary-stage.ts'], bundle: true, platform: 'node', format: 'esm', outfile: bundle,
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
  const { encodeStageFrame, openBinaryStage } = await import(pathToFileURL(bundle).href);
  const encoded = encodeStageFrame({ width: 1, height: 1, pixels: Uint8Array.of(2, 3, 4) });
  assert.deepEqual([...encoded], [1, 0, 0, 0, 1, 0, 0, 0, 2, 3, 4]);
  assert.throws(() => encodeStageFrame({ width: 2, height: 1, pixels: Uint8Array.of(0) }), /Invalid stage frame/);
  const section = (id, data) => [id, data.length, ...data];
  const str = value => [value.length, ...Buffer.from(value)];
  const exports = [4, ...str('memory'), 2, 0, ...str('cv_stage_process'), 0, 0,
    ...str('cv_stage_output_ptr'), 0, 1, ...str('cv_stage_output_len'), 0, 2];
  const module = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0,
    ...section(1, [2, 0x60, 0, 1, 0x7f, 0x60, 1, 0x7f, 1, 0x7f]),
    ...section(3, [3, 0, 1, 1]), ...section(5, [1, 1, 1, 1]), ...section(7, exports),
    ...section(10, [3, 4, 0, 0x41, 0, 0x0b, 4, 0, 0x41, 0, 0x0b, 4, 0, 0x41, 16, 0x0b]),
    ...section(11, [1, 0, 0x41, 0, 0x0b, 16, 1, 0, 0, 0, 2, 0, 0, 0, 0, 0, 128, 62, 0, 0, 0, 63]),
  ]);
  if (process.env.CV_VAL_BINARY_STAGE_FIXTURE) await writeFile(process.env.CV_VAL_BINARY_STAGE_FIXTURE, module);
  class TestTensor { constructor(type, data, dims) { Object.assign(this, { type, data, dims }); } }
  const run = await openBinaryStage(module, ['tensor'], TestTensor);
  const tensors = new Set();
  const [tensor] = run([encoded], tensors);
  assert.deepEqual(tensor.dims, [2]);
  assert.deepEqual([...tensor.data], [0.25, 0.5]);
  assert.equal(tensors.size, 1);
  console.log('Binary stage ABI passed');
} finally {
  await rm(directory, { recursive: true, force: true });
}
