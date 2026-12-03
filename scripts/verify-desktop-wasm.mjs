import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import electron from 'electron';

const root = process.cwd();
const pipelineMode = process.argv[2] === '--pipeline';
const [zip, video] = process.argv.slice(pipelineMode ? 3 : 2).map(file => path.resolve(file));
const [poseZip, poseVideo] = pipelineMode ? [] : [zip, video];
const [pipelineZip, pipelineVideo] = pipelineMode ? [zip, video] : [];
assert(process.argv.length === 2 || (process.argv.length === (pipelineMode ? 5 : 4) && zip && video),
  'Usage: node scripts/verify-desktop-wasm.mjs [--pipeline] [<model-zip> <video>]');
const tmp = await mkdtemp(path.join(os.tmpdir(), 'cvval-desktop-wasm-'));
function command(program, args, cwd = root) {
  const result = spawnSync(program, args, { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return result.stdout;
}
try {
  const demo = path.join(tmp, 'model');
  const examples = 'docs/model-packages/examples';
  command(process.execPath, [`${examples}/make-red-marker-model.mjs`, demo, '--linked']);
  const manifest = JSON.parse(command(process.execPath, [`${examples}/make-wasm-manifest.mjs`, demo,
    'red-marker', 'ball', 'assets/model.bin']));
  manifest.engine = { abiVersion: 1, cpu: 'assets/engine.wasm', functions: ['is_red'] };
  const modelZip = path.join(tmp, 'model.zip');
  const replacementZip = path.join(tmp, 'replacement.zip');
  await writeFile(path.join(demo, 'manifest.json'), JSON.stringify(manifest));
  command('zip', ['-qrD', modelZip, 'manifest.json', 'assets'], demo);
  await writeFile(path.join(demo, 'manifest.json'), JSON.stringify({ ...manifest, version: '1.1.0' }));
  command('zip', ['-qrD', replacementZip, 'manifest.json', 'assets'], demo);
  const input = path.join(tmp, 'sample.mkv');
  const long = path.join(tmp, 'long.mkv');
  for (const [file, duration] of [[input, 1], [long, 40]]) {
    command('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=red:s=16x16:r=2:d=${duration}`, '-c:v', 'ffv1', file]);
  }

  await writeFile(path.join(tmp, 'package.json'), JSON.stringify({ name: 'cvval-desktop-test', main: 'main.mjs', type: 'module' }));
  await writeFile(path.join(tmp, 'preload.cjs'), `
    const { contextBridge, ipcRenderer } = require('electron');
    const run = (input) => ipcRenderer.invoke('analysis:run', input, 'ball', 'red-marker');
    contextBridge.exposeInMainWorld('test', {
      run,
      pipeline: (sessionId, model) => ipcRenderer.invoke('analysis:run', { sessionId }, 'pipeline', model),
      open: input => ipcRenderer.invoke('video:open', input),
      wait: id => ipcRenderer.invoke('video:wait', id),
      frame: (id, index) => ipcRenderer.invoke('video:frame', id, index),
      close: id => ipcRenderer.send('video:close', id),
      analyzeSession: id => run({ sessionId: id }),
      pose: (input, model = 'mediapipe-pose-lite') => ipcRenderer.invoke('analysis:run', input, 'pose', model),
      legacy: input => ipcRenderer.invoke('analysis:run', input, 'ball', 'yolo11n-ball'),
      async cancel(input) {
        ipcRenderer.once('analysis:progress', () => ipcRenderer.send('analysis:cancel'));
        return run(input);
      }
    });
  `);
  await build({
    stdin: { resolveDir: root, contents: `
      import assert from 'node:assert/strict';
      import { existsSync, readdirSync, statSync } from 'node:fs';
      import { join } from 'node:path';
      import { unlink, writeFile } from 'node:fs/promises';
      import { BrowserWindow, app } from 'electron';
      import { DesktopCli } from './frontend/desktop/electron/desktop-cli';
      import { registerAnalysis } from './frontend/desktop/electron/analysis';
      import { readPipelineResult } from './backend/javascript/models/pipeline/result';
      const { CV_TEST_CONFIG } = process.env;
      const config = JSON.parse(CV_TEST_CONFIG);
      app.setPath('userData', config.profile);
      app.setAppPath(config.root);
      app.whenReady().then(async () => {
        const cli = new DesktopCli(config.store, config.entry, join(config.root, 'public/external/models'));
        let transferred = 0;
        const request = { op: 'install', kind: 'zip', source: config.modelZip };
        await cli.run(request, { onProgress() { transferred++; } });
        assert(transferred > 0);
        await cli.run({ ...request, source: config.replacementZip });
        assert.equal((await cli.run({ op: 'list' }))[0].version, '1.1.0');
        registerAnalysis(cli);
        const window = new BrowserWindow({ show: false, webPreferences: { preload: config.preload, sandbox: true } });
        await window.loadURL('about:blank');
        const result = await window.webContents.executeJavaScript('window.test.run(' + JSON.stringify(config.input) + ')');
        assert.equal(result.metadata.frameCount, 2);
        assert.equal(result.results[0][0].bbox[2], 1);
        const legacy = await window.webContents.executeJavaScript('window.test.legacy(' + JSON.stringify(config.input) + ')');
        assert.equal(legacy.id, 'yolo11n-ball');
        assert.equal(legacy.results.length, 2);
        const pose = await window.webContents.executeJavaScript('window.test.pose(' + JSON.stringify(config.input) + ')');
        assert.equal(pose.id, 'mediapipe-pose-lite');
        assert.equal(pose.results.length, 2);
        const repeatedPose = await window.webContents.executeJavaScript('window.test.pose(' + JSON.stringify(config.input) + ')');
        assert.deepEqual(repeatedPose.results, pose.results);
        await assert.rejects(window.webContents.executeJavaScript('window.test.cancel(' + JSON.stringify(config.long) + ')'), /Processing cancelled/);
        const session = await window.webContents.executeJavaScript('window.test.open(' + JSON.stringify(config.input) + ')');
        assert.equal(session.frameCount, 1);
        assert.equal(session.complete, false);
        await window.webContents.executeJavaScript('window.test.wait(' + JSON.stringify(session.id) + ')');
        await unlink(config.input);
        const id = JSON.stringify(session.id);
        const pixels = await window.webContents.executeJavaScript('window.test.frame(' + id + ', 1)');
        assert.equal(pixels.length, 16 * 16 * 3);
        assert.ok(pixels[0] > 200 && pixels[1] < 20 && pixels[2] < 20);
        const cached = await window.webContents.executeJavaScript('window.test.analyzeSession(' + id + ')');
        assert.deepEqual(cached.results, result.results);
        await window.webContents.executeJavaScript('window.test.close(' + id + ')');
        await assert.rejects(window.webContents.executeJavaScript('window.test.frame(' + id + ', 0)'), /session is closed/);
        const streaming = await window.webContents.executeJavaScript('window.test.open(' + JSON.stringify(config.long) + ')');
        assert.equal(streaming.complete, false);
        const streamed = await window.webContents.executeJavaScript('window.test.analyzeSession(' + JSON.stringify(streaming.id) + ')');
        assert.equal(streamed.results.length, 80);
        await window.webContents.executeJavaScript('window.test.close(' + JSON.stringify(streaming.id) + ')');
        if (config.pipelineZip) {
          const installed = await cli.run({ op: 'install', kind: 'zip', source: config.pipelineZip });
          const invoke = (method, ...args) => window.webContents.executeJavaScript(
            'window.test.' + method + '(' + args.map(value => JSON.stringify(value)).join(',') + ')');
          const session = await invoke('open', config.pipelineVideo);
          const { pipeline } = await invoke('pipeline', session.id, installed.id);
          assert.deepEqual(pipeline.frames.map(frame => frame.timestampUs), [0, 70_000, 170_000]);
          const saved = JSON.stringify(pipeline);
          await invoke('close', session.id);
          await cli.sequence(async () => {
            cli.discardAnalysisWorker();
            await cli.run({ op: 'remove', id: installed.id });
          });
          const reopened = await readPipelineResult(saved);
          assert.deepEqual(reopened, pipeline);
          assert.ok(reopened.targets.ball);
          assert.equal(reopened.targets['club.ball'].label, 'Custom ball');
          assert.ok(reopened.frames.every(frame => frame.targets['club.ball']));
        }
        if (config.poseZip) {
          const installed = await cli.sequence(async () => {
            cli.discardAnalysisWorker();
            return cli.run({ op: 'install', kind: 'zip', source: config.poseZip });
          });
          assert.equal(installed.id, 'mediapipe-pose-lite');
          assert.ok(installed.wasm.engine);
          const cpuFile = installed.wasm.files.find(file => file.path === installed.wasm.engine.cpu);
          const bundleEngine = join(config.root, 'public/external/models/v2/engines', cpuFile.sha256 + '.wasm');
          if (existsSync(bundleEngine) && statSync(bundleEngine).dev === statSync(config.store).dev) {
            const generation = readdirSync(config.store).find(name => name.startsWith('version-') &&
              existsSync(join(config.store, name, cpuFile.path)));
            assert.ok(generation);
            assert.equal(statSync(join(config.store, generation, cpuFile.path)).ino, statSync(bundleEngine).ino);
          }
          const poseSession = await window.webContents.executeJavaScript('window.test.open(' + JSON.stringify(config.poseVideo) + ')');
          const poseId = JSON.stringify(poseSession.id);
          try {
            function verifyPose(result, id) {
              assert.equal(result.id, id);
              assert.equal(result.metadata.frameCount, 3);
              assert.equal(result.results.length, 3);
              assert.equal(result.results[0], null);
              for (const field of ['landmarks3d', 'landmarks2dList', 'visibilityScoreList']) {
                assert.deepEqual(result.results.slice(1).map(frame => Object.keys(
                  field === 'landmarks3d' ? frame[field] : frame[field][0],
                ).length), [33, 33]);
              }
            }
            const call = 'window.test.pose({ sessionId: ' + poseId + ' })';
            const first = await window.webContents.executeJavaScript(call);
            const repeated = await window.webContents.executeJavaScript(call);
            verifyPose(first, installed.id);
            assert.deepEqual(repeated.results, first.results);
            await cli.sequence(async () => {
              cli.discardAnalysisWorker();
              await cli.run({ op: 'remove', id: installed.id });
            });
            for (const variant of ['lite', 'full', 'heavy']) {
              const model = 'mediapipe-pose-' + variant;
              const bundled = await window.webContents.executeJavaScript(
                'window.test.pose({ sessionId: ' + poseId + ' }, ' + JSON.stringify(model) + ')',
              );
              verifyPose(bundled, model);
              if (variant === 'lite') assert.deepEqual(bundled.results, first.results);
            }
            console.log('Electron bundled Pose Lite, Full and Heavy verified; installed Lite matches');
          } finally {
            await window.webContents.executeJavaScript('window.test.close(' + poseId + ')');
          }
        }
        await cli.run({ op: 'remove', id: 'red-marker' });
        assert.deepEqual(await cli.run({ op: 'list' }), []);
        console.log('Electron CLI IPC installation, replacement, analysis, progress, cancellation and removal passed');
        await writeFile(config.finished, 'passed');
        app.exit(0);
      }).catch(error => { console.error(error); app.exit(1); });
    ` },
    outfile: path.join(tmp, 'main.mjs'), platform: 'node', bundle: true, format: 'esm',
    external: ['electron'],
    banner: { js: "import {createRequire} from 'node:module'; const require = createRequire(import.meta.url);" },
  });

  const config = { root, modelZip, replacementZip, input, long, poseZip, poseVideo, pipelineZip, pipelineVideo, preload: path.join(tmp, 'preload.cjs'),
    finished: path.join(tmp, 'passed'), store: path.join(tmp, 'store'), profile: path.join(tmp, 'profile'),
    entry: path.join(root, 'out/desktop-cli/desktop-worker.mjs') };
  const env = { ...process.env, CV_TEST_CONFIG: JSON.stringify(config) };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electron, [tmp], { env, stdio: 'inherit' });
  const timer = setTimeout(() => child.kill(), poseZip ? 180_000 : 90_000);
  try {
    const { code, signal } = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code, signal }));
    });
    assert.equal(code, 0, `Electron IPC verification failed (${signal ?? code})`);
    assert.equal(await readFile(config.finished, 'utf8'), 'passed');
  } finally {
    clearTimeout(timer);
  }
} finally {
  await rm(tmp, { recursive: true, force: true, maxRetries: 5 });
}
