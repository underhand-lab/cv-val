import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = process.cwd();
const packageRoot = path.join(root, 'out/cli-package');
const windows = process.platform === 'win32';
const executable = path.join(packageRoot, windows ? 'cv-val.exe' : 'cv-val');
const argv = [];
const temp = await mkdtemp(path.join(os.tmpdir(), 'cvval-packaged-'));
const env = { ...process.env, PATH: path.join(temp, 'empty-path'), CV_VAL_MODEL_STORE: path.join(temp, 'store') };
const run = (...args) => JSON.parse(execFileSync(executable, [...argv, ...args, '--json'], { cwd: temp, env, encoding: 'utf8' }));

try {
  assert.match(await readFile(path.join(packageRoot, 'AGENTS.md'), 'utf8'), /CV-Val CLI/);
  assert.equal(run('models').summary.available, 12);
  const input = path.join(root, 'scripts/fixtures/cli-video.webm');
  for (const type of ['ball', 'pose']) {
    const output = path.join(temp, `${type}.pipeline.json`);
    const result = run('analyze', '--input', input, '--type', type, '--frames', '1', '--output', output);
    assert.equal(result.summary.frameCount, 1);
    assert.ok(JSON.parse(await readFile(output, 'utf8')).frames[0].targets[type]);
  }
  console.log('Packaged CLI discovered and analyzed bundled v3 models without system tools');
} finally {
  await rm(temp, { recursive: true, force: true });
}
