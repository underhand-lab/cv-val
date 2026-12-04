import { mkdir, mkdtemp, cp, readFile, rm, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const root = process.cwd();
const temp = await mkdtemp(path.join(os.tmpdir(), 'cv-val-real-analysis-'));
const modelStore = path.join(temp, 'store');
const env = { ...process.env, CV_VAL_MODEL_STORE: modelStore, PATH: '' };
const executable = path.join(root, 'out/cli', process.platform === 'win32' ? 'cv-val.exe' : 'cv-val');
const input = path.join(root, 'scripts/fixtures/cli-video.webm');

function run(args, success = true) {
  const result = spawnSync(executable, [...args, '--json'], { cwd: temp, env, encoding: 'utf8' });
  if ((result.status === 0) !== success) throw new Error([result.stdout, result.stderr].filter(Boolean).join('\n'));
  return JSON.parse(result.stdout);
}

async function analyze(type, model, expectedVersion) {
  const output = path.join(temp, `${type}.pipeline.json`);
  const result = run(['analyze', '--input', input, '--type', type, '--frames', '1', '--output', output]);
  assert.equal(result.summary.model, model);
  assert.deepEqual(result.summary.targets, [type]);
  assert.equal(result.summary.frameCount, 1);
  const payload = JSON.parse(await readFile(output, 'utf8'));
  const manifestPath = path.join(root, 'public/external/models/v3', model, 'manifest.json');
  const bundledVersion = expectedVersion ?? JSON.parse(await readFile(manifestPath, 'utf8')).version;
  assert.equal(payload.packageVersion, bundledVersion);
  assert.equal(payload.frames[0].timestampUs, 0);
  assert.ok(payload.frames[0].targets[type]);
}

try {
  const legacyDir = path.join(temp, 'legacy');
  await mkdir(legacyDir);
  for (const schemaVersion of [1, 2]) {
    await writeFile(path.join(legacyDir, 'manifest.json'), JSON.stringify({ schemaVersion }));
    assert.match(run(['models', '--add-model', legacyDir], false).error.message, /Only v3/);
  }

  await mkdir(modelStore, { recursive: true });
  await writeFile(path.join(modelStore, 'index.json'), JSON.stringify([
    { key: 'version-legacy', manifest: { id: 'yolo11n-ball', schemaVersion: 2 } },
  ]));
  assert.deepEqual(run(['models']).summary.installed, []);
  await analyze('ball', 'yolo11n-ball');
  await analyze('pose', 'mediapipe-pose-lite');
  await analyze('bat', 'yolo11n-bat');
  const custom = path.join(temp, 'ball');
  await cp(path.join(root, 'public/external/models/v3/yolo11n-ball'), custom, { recursive: true });
  const manifestPath = path.join(custom, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  await writeFile(manifestPath, JSON.stringify({ ...manifest, version: '3.0.1' }));
  assert.equal(run(['models', '--add-model', custom]).summary.installed.version, '3.0.1');
  await analyze('ball', 'yolo11n-ball', '3.0.1');
  assert.equal(run(['analyze', '--input', input, '--type', 'ball', '--mock'], false).error.code, 'MOCK_UNSUPPORTED');
  console.log('CLI v3 defaults, installation, legacy rejection and browser-free inference passed');
} finally {
  await rm(temp, { recursive: true, force: true });
}
