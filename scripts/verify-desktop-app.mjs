import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { access, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, ipcMain } from 'electron';

const root = resolve('.');
const profile = process.env.CVVAL_DESKTOP_TEST_PROFILE;
assert.ok(profile, 'Run this check with npm run test:desktop');
app.setAppPath(root);
app.setPath('userData', profile);
process.env.CV_VAL_ORT_LIBRARY = join(root, 'out/native', {
  darwin: 'libonnxruntime.dylib', linux: 'libonnxruntime.so', win32: 'onnxruntime.dll',
}[process.platform]);
delete process.env.CV_VAL_NATIVE_SERVICE;

function workerModels() {
  return new Promise((resolve, reject) => {
    const worker = fork(join(root, 'out/desktop-cli/desktop-worker.mjs'), [], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', CV_VAL_MODEL_STORE: join(profile, 'models') },
      serialization: 'advanced',
      execArgv: [],
    });
    worker.once('error', reject);
    worker.once('exit', code => reject(new Error(`Desktop worker exited before replying (${code})`)));
    worker.once('message', message => {
      if (worker.connected) worker.disconnect();
      if (message.kind === 'result') resolve(message.value);
      else reject(new Error(message.message ?? 'Invalid Desktop worker response'));
    });
    worker.send({ op: 'list' });
  });
}

const windowReady = new Promise((resolve, reject) => {
  app.once('browser-window-created', (_event, window) => {
    window.webContents.once('did-fail-load', (_event, code, description) => {
      reject(new Error(`Renderer load failed (${code}): ${description}`));
    });
    window.webContents.once('did-finish-load', () => resolve(window));
  });
});
await import(pathToFileURL(join(root, 'out/main/index.js')).href);

async function verify() {
  await access(process.env.CV_VAL_ORT_LIBRARY);
  assert.ok(Array.isArray(await workerModels()), 'Expected a model list from the Desktop worker');
  const window = await windowReady;
  const video = await readFile(join(root, 'scripts/fixtures/cli-video.webm'));
  // A file in place of the plugin folder makes the first analysis fail while it prepares the plugins.
  const plugins = join(profile, 'models/plugins');
  await mkdir(join(profile, 'models'), { recursive: true });
  await writeFile(plugins, '');
  ipcMain.handleOnce('test:repair-plugins', () => rm(plugins));
  const result = await window.webContents.executeJavaScript(`(async () => {
    const bytes = Uint8Array.from(atob(${JSON.stringify(video.toString('base64'))}), c => c.charCodeAt(0));
    const session = await window.api.video.open(new Blob([bytes], { type: 'video/webm' }));
    let output;
    try {
      const ready = await window.api.video.wait(session.id);
      const analyze = () => window.api.analysis.runSession(session.id, 'pipeline', 'yolo11n-ball');
      const failed = await analyze().then(() => false, () => true);
      await window.electron.ipcRenderer.invoke('test:repair-plugins');
      // Model lists requested around the retry must not collide with preparing the plugins.
      const lists = [window.api.models.list()];
      const retry = analyze();
      for (let i = 0; i < 5; i++) lists.push(window.api.models.list());
      const [analysis] = await Promise.all([retry, ...lists]);
      const { analysisTools, ...primary } = analysis.pipeline;
      const requested = await window.api.plugins.runMissing(JSON.stringify(primary), 30, [], ['ball-speed-angle']);
      output = {
        failed, requested: Object.keys(requested.analysisTools),
        backend: ready.backend, savedFrames: ready.savedFrames, error: ready.error, frameCount: ready.frameCount,
        frames: analysis.pipeline?.frames.length, model: analysis.pipeline?.packageId,
      };
    } finally {
      window.api.video.close(session.id);
    }
    const closed = await window.api.video.info(session.id).then(() => false, () => true);
    return { ...output, closed };
  })()`);
  assert.equal(result.failed, true, 'Expected the first analysis to fail');
  assert.deepEqual(result.requested, ['ball-speed-angle']);
  assert.equal(result.backend, 'ffmpeg');
  assert.equal(result.model, 'yolo11n-ball');
  assert.ok(result.frameCount > 0);
  assert.equal(result.frames, result.frameCount);
  assert.equal(result.closed, true);
  assert.equal(result.error, undefined);
  const unsaved = !!process.env.CVVAL_FRAME_CACHE_LIMIT;
  assert.equal(result.savedFrames, unsaved ? 0 : result.frameCount);
  const cached = await readdir(join(profile, 'frame-cache/v1')).catch(() => []);
  assert.equal(cached.length, unsaved ? 0 : 1);
  console.log(`Desktop renderer, preload, JS worker and native analysis passed${unsaved ? ' without saved frames' : ''}`);
}

void verify().then(() => app.quit(), error => {
  console.error(error);
  app.exit(1);
});
