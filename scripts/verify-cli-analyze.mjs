import { mkdtemp, mkdir, copyFile, rm, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const root = process.cwd();
const temp = await mkdtemp(path.join(os.tmpdir(), 'cv-val-real-analysis-'));
const env = { ...process.env, CV_VAL_MODEL_STORE: path.join(temp, 'store') };
const executable = path.join(root, 'out/cli/index.js');
function run(args, success = true) {
  const childEnv = args[0] === 'analyze' && args.includes('pose') ? { ...env, PATH: '' } : env;
  const result = spawnSync(process.execPath, [executable, ...args, ...(args[0] === 'analyze' ? ['--frames', '1'] : []), '--json'], { cwd: temp, env: childEnv, encoding: 'utf8' });
  if ((result.status === 0) !== success) throw new Error([result.stdout, result.stderr].filter(Boolean).join("\n"));
  return JSON.parse(result.stdout);
}
try {
  const input = path.join(temp, 'input.webm');
  await copyFile(path.join(root, 'scripts/fixtures/cli-video.webm'), input);
  const modelRoot = path.join(temp, 'models');
  const bundledDir = path.join(modelRoot, 'v2', 'yolo11n-ball');
  const examples = path.join(root, 'docs/model-packages/examples');
  for (const args of [
    ['make-red-marker-model.mjs', bundledDir],
    ['make-wasm-manifest.mjs', bundledDir, 'yolo11n-ball', 'ball', 'assets/model.bin'],
  ]) {
    const [script, ...parameters] = args;
    const result = spawnSync(process.execPath, [path.join(examples, script), ...parameters], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    if (script === 'make-wasm-manifest.mjs') {
      await writeFile(path.join(bundledDir, 'manifest.json'), result.stdout);
    }
  }
  const bundledArgs = ['analyze', '--input', input, '--type', 'ball', '--model-root', modelRoot];
  const bundled = run(bundledArgs);
  assert.equal(bundled.summary.model, 'yolo11n-ball');
  assert.equal(bundled.summary.frameCount, 1);
  assert.ok(run(['validate', '--input', bundled.outputs[0]]).summary.valid);

  const packageDir = path.join(temp, 'package');
  await mkdir(path.join(packageDir, 'assets'), { recursive: true });
  await copyFile(path.join(root, 'docs/model-packages/examples/yolo11n-ball.json'), path.join(packageDir, 'manifest.json'));
  for (const file of ['model.json', 'group1-shard1of3.bin', 'group1-shard2of3.bin', 'group1-shard3of3.bin']) {
    await copyFile(path.join(root, 'public/external/models/yolo11/yolo11n_web_model', file), path.join(packageDir, 'assets', file));
  }
  await writeFile(path.join(bundledDir, 'manifest.json'), '{}');
  run(bundledArgs, false);
  const installed = run(['models', '--add-model', packageDir]);
  if (installed.summary.installed.id !== 'yolo11n-ball') throw new Error('model installation failed');
  const listed = run(['models']);
  if (!listed.summary.installed.some(model => model.id === 'yolo11n-ball')) throw new Error('installed model missing');
  const result = run(['analyze', '--input', input, '--type', 'ball', '--model', 'yolo11n-ball', '--model-root', modelRoot]);
  if (result.summary.frameCount !== 1 || result.summary.model !== 'yolo11n-ball') throw new Error('actual analysis failed');
  if (!run(['validate', '--input', result.outputs[0]]).summary.valid) throw new Error('analysis output invalid');
  const zip = path.join(temp, 'model.zip');
  const archive = spawnSync('zip', ['-q', '-r', zip, 'manifest.json', 'assets'], { cwd: packageDir, encoding: 'utf8' });
  if (archive.status !== 0) throw new Error(archive.stderr || 'zip unavailable');
  if (run(['models', '--add-model', zip]).summary.installed.id !== 'yolo11n-ball') throw new Error('ZIP installation failed');
  for (const type of ['pose', 'bat']) {
    const analysis = run(['analyze', '--input', input, '--type', type]);
    if (analysis.summary.frameCount !== 1 || !run(['validate', '--input', analysis.outputs[0]]).summary.valid) {
      throw new Error(`Invalid ${type} analysis`);
    }
  }
  const onnxDir = path.join(temp, 'onnx');
  await mkdir(path.join(onnxDir, 'assets'), { recursive: true });
  const model = onnxFixture();
  await writeFile(path.join(onnxDir, 'assets/model.onnx'), model);
  await writeFile(path.join(onnxDir, 'manifest.json'), JSON.stringify({
    schemaVersion: 1, id: 'onnx-smoke-test', version: '1.0.0', label: 'ONNX smoke test', resultType: 'ball',
    adapter: { id: 'onnx-yolo11-ball', apiVersion: 1 }, entrypoint: 'assets/model.onnx',
    files: [{ path: 'assets/model.onnx', size: model.length, sha256: createHash('sha256').update(model).digest('hex') }],
  }));
  run(['models', '--add-model', onnxDir]);
  const onnx = run(['analyze', '--input', input, '--type', 'ball', '--model', 'onnx-smoke-test']);
  if (onnx.summary.frameCount !== 1 || !run(['validate', '--input', onnx.outputs[0]]).summary.valid) {
    throw new Error('Invalid ONNX analysis');
  }
  if (run(['analyze', '--input', input, '--type', 'ball', '--mock'], false).error.code !== 'MOCK_UNSUPPORTED') throw new Error('mock should fail');
  console.log('CLI model installation and browser-free pose, ball, bat and ONNX inference passed');
} finally {
  await rm(temp, { recursive: true, force: true });
}

// Minimal ONNX protobuf for a shape-compatible graph that emits zero detections.
function onnxFixture() {
  function varint(value) {
    const bytes = [];
    while (value > 127) {
      bytes.push((value & 127) | 128);
      value >>>= 7;
    }
    return Buffer.from([...bytes, value]);
  }
  const message = (...fields) => Buffer.concat(fields);
  function field(id, value) {
    if (typeof value === 'number') return message(varint(id << 3), varint(value));
    const data = Buffer.from(value);
    return message(varint((id << 3) | 2), varint(data.length), data);
  }
  function valueInfo(name, dims) {
    const shape = message(...dims.map(dim => field(1, field(1, dim))));
    return message(field(1, name), field(2, field(1, message(field(1, 1), field(2, shape)))));
  }
  const node = message(field(1, 'shape'), field(2, 'detections'), field(4, 'ConstantOfShape'));
  const shape = message(field(1, 3), field(2, 7), field(7, 1), field(7, 84), field(7, 8400), field(8, 'shape'));
  const graph = message(field(1, node), field(2, 'cvval-test'), field(5, shape),
    field(11, valueInfo('image', [1, 640, 640, 3])), field(12, valueInfo('detections', [1, 84, 8400])));
  return message(field(1, 8), field(7, graph), field(8, field(2, 13)));
}
