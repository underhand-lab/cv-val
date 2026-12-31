import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const tempDir = await mkdtemp(path.join(os.tmpdir(), 'cv-val-cli-'));
const file = path.join(tempDir, 'ball.cvbl');
const payload = Buffer.from(JSON.stringify({
  metadata: [{ fps: 30, width: 640, height: 480, duration: 1 }],
  ballList: [{ selectedIdx: 0, candidates: [{ x: 1, y: 2, width: 3, height: 4, confidence: 0.9 }] }],
}));
const header = Buffer.alloc(4);
header.writeUInt32LE(payload.byteLength, 0);
const videoCount = Buffer.alloc(4);
videoCount.writeUInt32LE(0, 0);
await writeFile(file, Buffer.concat([header, payload, videoCount]));

function run(args) {
  const result = spawnSync(process.execPath, ['scripts/run-cli.mjs', ...args], {
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    console.error(result.stderr || result.stdout);
    process.exit(result.status ?? 1);
  }
  return JSON.parse(result.stdout);
}

const inspected = run(['inspect', '--input', file, '--json']);
if (!inspected.ok || inspected.summary.type !== 'ball' || inspected.summary.frameCount !== 1) {
  throw new Error('inspect JSON contract failed');
}

const validated = run(['validate', '--input', file, '--json']);
if (!validated.ok || validated.summary.valid !== true) {
  throw new Error('validate JSON contract failed');
}

const exported = run(['export', '--input', file, '--format', 'csv', '--json']);
if (!exported.ok || exported.summary.format !== 'csv' || exported.outputs.length !== 1) {
  throw new Error('export JSON contract failed');
}

const pipelineFile = path.join(tempDir, 'ball.pipeline.json');
const pipeline = JSON.stringify({
  schemaVersion: 1,
  packageId: 'yolo11n-ball',
  packageVersion: '1.0.0',
  targets: { ball: { id: 'ball', label: null, sha256: '', definition: { type: 'object', required: ['x'] } } },
  frames: [{ frameIndex: 0, timestampUs: 0, targets: { ball: { status: 'detected', items: [{ x: 1 }] } } }],
  analysisTools: {},
  pluginErrors: [],
});
await writeFile(pipelineFile, pipeline);

const pipelineInspected = run(['inspect', '--input', pipelineFile, '--json']);
if (pipelineInspected.summary.frameCount !== 1 || pipelineInspected.summary.detectedFrames.ball !== 1) {
  throw new Error('pipeline inspect contract failed');
}
if (run(['validate', '--input', pipelineFile, '--json']).summary.valid !== true) {
  throw new Error('pipeline validate contract failed');
}
for (const format of ['csv', 'json']) {
  const [output] = run(['export', '--input', pipelineFile, '--format', format, '--json']).outputs;
  if (output === pipelineFile) throw new Error('pipeline export overwrote its input');
}

await rm(tempDir, { recursive: true, force: true });
console.log('cli contract smoke test passed');
