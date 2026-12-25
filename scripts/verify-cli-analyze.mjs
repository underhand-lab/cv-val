import { mkdir, mkdtemp, cp, readFile, realpath, rm, truncate, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const root = process.cwd();
const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'cv-val-real-analysis-')));
const modelStore = path.join(temp, 'store');
const env = { ...process.env, CV_VAL_MODEL_STORE: modelStore, PATH: '' };
const executable = path.join(root, 'out/cli', process.platform === 'win32' ? 'cv-val.exe' : 'cv-val');
const input = path.join(root, 'scripts/fixtures/cli-video.webm');

function run(args, success = true, settings = {}) {
  const result = spawnSync(executable, [...args, '--json'], { cwd: temp, env: { ...env, ...settings }, encoding: 'utf8' });
  if (result.error) throw result.error;
  assert.equal(result.signal, null, `CLI ${args[0]} terminated by ${result.signal}\n${result.stderr}`);
  assert.equal(result.status === 0, success,
    `CLI ${args[0]} exited with status ${result.status}\n${result.stdout}${result.stderr}`);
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

async function verifyFrameDirectories() {
  const explicit = path.join(temp, 'explicit.frames');
  const decoded = run(['decode', '--input', input, '--frames-dir', explicit]);
  assert.deepEqual(decoded.outputs, [explicit]);
  const manifest = JSON.parse(await readFile(path.join(explicit, 'manifest.json'), 'utf8'));
  assert.equal(manifest.state, 'complete');
  const { width, height, frameCount } = manifest;
  const defaultDirectory = path.join(temp, 'cli-video.webm.frames');
  for (const [name, size] of [['frames.rgb', width * height * frameCount * 3], ['frames.rgb.pts', frameCount * 8]]) {
    const bytes = await readFile(path.join(explicit, name));
    assert.equal(bytes.length, size);
    assert.deepEqual(bytes, await readFile(path.join(defaultDirectory, name)));
  }
  assert.equal(run(['decode', '--input', input, '--frames-dir', explicit], false).error.code, 'FRAME_DIRECTORY_CONFLICT');
  const defaultInput = path.join(temp, 'standalone.webm');
  await cp(input, defaultInput);
  const standalone = run(['decode', '--input', 'standalone.webm']);
  assert.deepEqual(standalone.outputs, [path.join(temp, 'standalone.webm.frames')]);

  const videoOutput = path.join(temp, 'video.pipeline.json');
  run(['analyze', '--input', input, '--type', 'ball', '--frames-dir', explicit, '--output', videoOutput]);
  const directoryResult = run(['analyze', '--input', explicit, '--type', 'ball']);
  assert.deepEqual(directoryResult.outputs, [explicit + '.pipeline.json']);
  const video = JSON.parse(await readFile(videoOutput, 'utf8'));
  const directory = JSON.parse(await readFile(directoryResult.outputs[0], 'utf8'));
  assert.deepEqual(directory.frames, video.frames);
  assert.equal(directory.frames.length, frameCount);
  assert.equal(run(['analyze', '--input', explicit, '--type', 'ball', '--frames-dir', 'unused'], false).error.code, 'INVALID_FRAMES_DIR');

  // A video over the cache limit is analyzed without saving its frames, unless they were asked for.
  const limited = { CVVAL_FRAME_CACHE_LIMIT: '1000' };
  await cp(input, path.join(temp, 'long.webm'));
  const long = ['analyze', '--input', 'long.webm', '--type', 'ball'];
  const longResult = run(long, true, limited);
  assert.deepEqual(JSON.parse(await readFile(longResult.outputs[0], 'utf8')).frames, video.frames);
  await assert.rejects(readFile(path.join(temp, 'long.webm.frames/manifest.json')), { code: 'ENOENT' });
  assert.match(run([...long, '--frames-dir', 'long.frames'], false, limited).error.message, /exceeds frame cache limit/);

  const corrupt = path.join(temp, 'corrupt.frames');
  await cp(explicit, corrupt, { recursive: true });
  await truncate(path.join(corrupt, 'frames.rgb.pts'), frameCount * 8 - 1);
  const output = corrupt + '.pipeline.json';
  assert.equal(run(['analyze', '--input', corrupt, '--type', 'ball', '--frames', '1'], false).error.code, 'INVALID_FRAME_DIRECTORY');
  await assert.rejects(readFile(output), { code: 'ENOENT' });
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
  await verifyFrameDirectories();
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
