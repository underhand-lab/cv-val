import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = process.cwd();
const packageRoot = path.join(root, 'out/cli-package');
const windows = process.platform === 'win32';
const executable = path.join(packageRoot, windows ? 'runtime/node.exe' : 'cv-val');
const argv = windows ? [path.join(packageRoot, 'app/index.js')] : [];
const temp = await mkdtemp(path.join(os.tmpdir(), 'cvval-packaged-'));
const userModel = path.join(temp, 'model');
const env = { ...process.env, PATH: path.join(temp, 'empty-path'), CV_VAL_MODEL_STORE: path.join(temp, 'store') };
const run = (...args) => JSON.parse(execFileSync(executable, [...argv, ...args, '--json'], { cwd: temp, env, encoding: 'utf8' }));
const generate = (script, ...args) => execFileSync(process.execPath, [
  path.join(root, 'docs/model-packages/examples', script), ...args,
], { encoding: 'utf8' });

try {
  assert.ok(run('models').summary.available > 0);
  generate('make-red-marker-model.mjs', userModel);
  const manifest = JSON.parse(generate('make-wasm-manifest.mjs', userModel, 'red-marker', 'ball', 'assets/model.bin'));
  await writeFile(path.join(userModel, 'manifest.json'), JSON.stringify(manifest));
  assert.equal(run('models', '--add-model', userModel).summary.installed.id, 'red-marker');
  manifest.version = '1.1.0';
  await writeFile(path.join(userModel, 'manifest.json'), JSON.stringify(manifest));
  assert.equal(run('models', '--add-model', userModel).summary.installed.version, '1.1.0');

  const input = path.join(root, 'scripts/fixtures/cli-video.webm');
  for (const [type, model, extension, count] of [
    ['ball', 'red-marker', 'cvbl', 2],
    ['pose', 'mediapipe-pose-lite', 'cvp', 1],
  ]) {
    const result = run('analyze', '--input', input, '--type', type, '--model', model,
      '--frames', String(count), '--output', path.join(temp, `analysis.${extension}`));
    assert.equal(result.summary.frameCount, count);
    assert.equal(run('validate', '--input', result.outputs[0]).summary.valid, true);
  }
  console.log('Packaged CLI model discovery, replacement, Wasm and pose analysis passed without system tools');
} finally {
  await rm(temp, { recursive: true, force: true });
}
