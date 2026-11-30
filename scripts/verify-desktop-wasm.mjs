import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import electron from 'electron';

const root = process.cwd();
const tmp = await mkdtemp(path.join(os.tmpdir(), 'cvval-desktop-wasm-'));
function command(program, args, cwd = root) {
  const result = spawnSync(program, args, { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return result.stdout;
}
try {
  const demo = path.join(tmp, 'model');
  const examples = 'docs/model-packages/examples';
  command(process.execPath, [`${examples}/make-red-marker-model.mjs`, demo]);
  const manifest = JSON.parse(command(process.execPath, [`${examples}/make-wasm-manifest.mjs`, demo,
    'red-marker', 'ball', 'assets/model.bin']));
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
      import { BrowserWindow, app } from 'electron';
      import { DesktopCli } from './electron/desktop-cli';
      import { registerAnalysis } from './electron/analysis';
      const { CV_TEST_CONFIG } = process.env;
      const config = JSON.parse(CV_TEST_CONFIG);
      app.setPath('userData', config.profile);
      app.setAppPath(config.root);
      app.whenReady().then(async () => {
        const cli = new DesktopCli(config.store, config.entry);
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
        await assert.rejects(window.webContents.executeJavaScript('window.test.cancel(' + JSON.stringify(config.long) + ')'), /Processing cancelled/);
        await cli.run({ op: 'remove', id: 'red-marker' });
        assert.deepEqual(await cli.run({ op: 'list' }), []);
        console.log('Electron CLI IPC installation, replacement, analysis, progress, cancellation and removal passed');
        app.exit(0);
      }).catch(error => { console.error(error); app.exit(1); });
    ` },
    outfile: path.join(tmp, 'main.mjs'), platform: 'node', bundle: true, format: 'esm',
    external: ['electron'],
    banner: { js: "import {createRequire} from 'node:module'; const require = createRequire(import.meta.url);" },
  });

  const config = { root, modelZip, replacementZip, input, long, preload: path.join(tmp, 'preload.cjs'),
    store: path.join(tmp, 'store'), profile: path.join(tmp, 'profile'),
    entry: path.join(root, 'out/desktop-cli/desktop-worker.mjs') };
  const env = { ...process.env, CV_TEST_CONFIG: JSON.stringify(config) };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electron, [tmp], { env, stdio: 'inherit' });
  const timer = setTimeout(() => child.kill(), 60_000);
  try {
    const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
    assert.equal(code, 0, 'Electron IPC verification failed');
  } finally {
    clearTimeout(timer);
  }
} finally {
  await rm(tmp, { recursive: true, force: true, maxRetries: 5 });
}
