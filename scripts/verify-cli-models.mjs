import { spawnSync } from 'node:child_process';

const result = spawnSync(process.execPath, ['scripts/run-cli.mjs', 'models', '--json'], {
  encoding: 'utf8',
});

if (result.status !== 0) {
  console.error(result.stderr || result.stdout);
  process.exit(result.status ?? 1);
}

const parsed = JSON.parse(result.stdout);
if (!parsed.ok || parsed.command !== 'models') {
  throw new Error('models JSON contract failed');
}

const summary = parsed.summary;
if (!summary?.modelRoot || !Array.isArray(summary.models) || summary.count !== summary.models.length) {
  throw new Error('models summary shape failed');
}

const ids = new Set(summary.models.map((model) => model.id));
for (const id of [
  'mediapipe/pose_landmarker_lite.task',
  'mediapipe/pose_landmarker_full.task',
  'mediapipe/pose_landmarker_heavy.task',
  'yolo11/yolo11n_web_model',
  'yolo11/yolo11n-seg_web_model',
  'yolo26/yolo26n_web_model',
]) {
  if (!ids.has(id)) {
    throw new Error(`missing model id: ${id}`);
  }
}

for (const model of summary.models) {
  if (!model.available || model.missingAssets.length !== 0) {
    throw new Error(`model unavailable: ${model.id}`);
  }
}

console.log('cli models smoke test passed');
