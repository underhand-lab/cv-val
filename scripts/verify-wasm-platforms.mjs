import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const root = process.cwd();
const gpu = process.env.CV_VAL_VERIFY_WEBGL === '1';
const [poseZip, poseVideo] = process.argv.slice(2).map(file => path.resolve(file));
assert(process.argv.length === 2 || (process.argv.length === 4 && poseZip && poseVideo),
  'Usage: node scripts/verify-wasm-platforms.mjs [<pose-zip> <pose-video>]');
const temp = await mkdtemp(path.join(os.tmpdir(), 'cvval-wasm-platforms-'));
const browserScript = await mkdtemp(path.join(root, 'out', 'wasm-platform-check-'));
const cli = path.join(root, 'out/cli/index.js');
const env = { ...process.env, CV_VAL_MODEL_STORE: path.join(temp, 'store'), CV_VAL_CHROME: 'unavailable-for-cli-test' };
function command(program, args, options = {}) {
  const result = spawnSync(program, args, { encoding: 'utf8', ...options });
  assert.equal(result.status, 0, result.stderr || result.error?.message || result.stdout);
  return result.stdout;
}
const run = args => JSON.parse(command(process.execPath, [cli, ...args, '--json'], { env, cwd: temp }));
let server;
let browser;
let timer;
try {
  const generate = name => path.join(root, 'docs/model-packages/examples', name);
  command(process.execPath, [generate('make-red-marker-model.mjs'), temp, gpu ? '--gpu' : '--linked']);
  const manifest = JSON.parse(command(process.execPath,
    [generate('make-wasm-manifest.mjs'), temp, 'red-marker', 'ball', 'assets/model.bin']));
  manifest.engine = { abiVersion: 1, cpu: 'assets/engine.wasm', functions: ['is_red'] };
  if (gpu) manifest.engine.gpu = { path: 'assets/engine-gpu.wasm', capability: 'webgl2-rgba32f-v1' };
  await writeFile(path.join(temp, 'manifest.json'), JSON.stringify(manifest));
  const zip = name => command('zip', ['-qrD', name, 'manifest.json', 'assets'], { cwd: temp });
  zip('model.zip');
  assert.equal(run(['models', '--add-model', 'model.zip']).summary.installed.id, 'red-marker');
  const nextManifest = { ...manifest, version: '1.1.0' };
  await writeFile(path.join(temp, 'manifest.json'), JSON.stringify(nextManifest));
  zip('replacement.zip');
  await writeFile(path.join(temp, 'manifest.json'), JSON.stringify({ ...manifest, id: 'red-marker-sibling' }));
  zip('sibling.zip');
  await writeFile(path.join(temp, 'manifest.json'), JSON.stringify(nextManifest));
  assert.equal(run(['models', '--add-model', 'replacement.zip']).summary.installed.version, '1.1.0');
  assert.equal(run(['models', '--model-root', path.join(cli, '../models')]).summary.installed[0].wasm.backend.abiVersion, 1);

  // A corrupt replacement must leave the active model intact.
  await writeFile(path.join(temp, 'assets/model.bin'), Uint8Array.of(0, 0, 0, 0));
  zip('corrupt.zip');
  const rejected = spawnSync(process.execPath, [cli, 'models', '--add-model', 'corrupt.zip', '--json'], { env, cwd: temp, encoding: 'utf8' });
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stdout, /SHA-256/);
  assert.equal(run(['models', '--model-root', path.join(cli, '../models')]).summary.installed[0].version, '1.1.0');

  const input = path.join(temp, 'sample.mkv');
  command('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=16x16:r=2:d=1',
    '-f', 'lavfi', '-i', 'color=black:s=16x16:r=2:d=1', '-filter_complex',
    '[0:v][1:v]concat=n=2:v=1:a=0', '-c:v', 'ffv1', '-y', input]);
  const args = ['analyze', '--input', input, '--type', 'ball', '--model', 'red-marker'];
  const analysis = run(args);
  const payload = await readFile(analysis.outputs[0]);
  const frames = JSON.parse(payload.subarray(4, 4 + payload.readUInt32LE(0))).ballList.map(frame => frame.candidates);
  assert.deepEqual(frames.map(frame => frame.length), [1, 1, 0, 0]);
  const raw = command('ffmpeg', ['-v', 'error', '-i', input, '-fps_mode', 'passthrough',
    '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { encoding: null });

  let pose;
  if (poseZip) {
    const model = run(['models', '--add-model', poseZip]).summary.installed.id;
    const analysis = run(['analyze', '--input', poseVideo, '--type', 'pose', '--model', model,
      '--output', path.join(temp, 'pose.cvp')]);
    const data = await readFile(analysis.outputs[0]);
    const payload = JSON.parse(data.subarray(4, 4 + data.readUInt32LE(0)));
    const installed = run(['models']).summary.installed.find(entry => entry.id === model);
    assert.ok(installed, 'Pose ZIP must be installed before analysis');
    pose = { model, frames: payload.landmarks3d.map((landmarks3d, index) => landmarks3d === null ? null : ({
      landmarks3d, landmarks2dList: [payload.landmarks2d[0][index]],
      visibilityScoreList: [payload.visibility[0][index]],
    })) };
    assert.deepEqual(pose.frames.map(frame => Object.keys(frame?.landmarks3d ?? {}).length), [0, 33, 33]);
  }

  let reply;
  const result = new Promise(resolve => { reply = resolve; });
  server = await createServer({
    configFile: false,
    server: { host: '127.0.0.1', port: 0 },
    optimizeDeps: { noDiscovery: true, include: ['ajv', '@tensorflow/tfjs', '@mediapipe/tasks-vision', '@capacitor/core', '@capacitor/filesystem', 'hash-wasm', '@zip.js/zip.js'] },
    resolve: { alias: {
      '@backend/pipeline': path.join(root, 'backend/javascript/models/pipeline'),
      '@backend/cv-val/core': path.join(root, 'backend/javascript/packages/cv-val/core'),
      '@backend/cv-val/cli': path.join(root, 'backend/javascript/packages/cv-val/cli'),
      '@shared': path.join(root, 'frontend/shared/shared'),
      '@apps': path.join(root, 'frontend/shared/apps'),
      '@packages': path.join(root, 'frontend/shared/packages'),
      '@cv-val-ui': path.join(root, 'frontend/shared/packages/cv-val-ui'),
    } },
    plugins: [{ name: 'wasm-platform-fixture', configureServer({ middlewares }) {
      middlewares.use(async (request, response, next) => {
        const url = request.url;
        if (url === '/fixture') {
          response.setHeader('Content-Type', 'text/html');
          response.end(`<script type="module" src="/${path.relative(root, browserScript)}/index.ts"></script>`);
        } else if (url === '/pixels') response.end(raw);
        else if (poseZip && url === '/pose.zip') response.end(await readFile(poseZip));
        else if (poseVideo && url === '/pose.mp4') {
          response.setHeader('Content-Type', 'video/mp4');
          response.end(await readFile(poseVideo));
        }
        else if (['/model.zip', '/replacement.zip', '/corrupt.zip', '/sibling.zip'].includes(url)) response.end(await readFile(path.join(temp, url.slice(1))));
        else if (url === '/result' && request.method === 'POST') {
          let body = '';
          for await (const chunk of request) body += chunk;
          response.end();
          reply(JSON.parse(body));
        } else next();
      });
    } }],
  });
  await writeFile(path.join(browserScript, 'index.ts'), `
    const post = value => fetch('/result', { method: 'POST', body: JSON.stringify(value) });
    const fetchFixture = async path => {
      const response = await fetch(path).catch(error => { throw Error(path + ': ' + error.message); });
      if (!response.ok) throw Error(path + ': HTTP ' + response.status);
      return response;
    };
    let phase = 'load browser modules';
    try {
      const { getModelStorage, openAnalysisDetector } = await import('@apps/models/desktop');
      const { databaseRequest } = await import('@apps/models/storage/database');
      const engineKeys = async () => (await databaseRequest('files', 'readonly', store => store.getAllKeys()))
        .filter(key => typeof key === 'string' && key.startsWith('engine-'));
      const storage = getModelStorage();
      const install = async path => storage.importPackage('zip', await (await fetchFixture(path)).blob());
      phase = 'install test models';
      await Promise.all([install('/model.zip'), install('/sibling.zip')]);
      if ((await engineKeys()).length !== ${gpu ? 2 : 1}) throw Error('Two packages must share the engine files');
      await install('/replacement.zip');
      let rejected = false;
      try { await install('/corrupt.zip'); } catch { rejected = true; }
      if (!rejected || !(await storage.list()).some(model => model.id === 'red-marker' && model.version === '1.1.0')) throw Error('Replacement validation failed');
      phase = 'analyze marker fixture';
      const { detector, release } = await openAnalysisDetector('ball', 'red-marker');
      const raw = new Uint8Array(await (await fetchFixture('/pixels')).arrayBuffer());
      const frames = [];
      try {
        await detector.initialize();
        await storage.remove('red-marker');
        await storage.remove('red-marker-sibling');
        if ((await engineKeys()).length !== ${gpu ? 2 : 1}) throw Error('Active analysis lost its engine files');
        for (let start = 0; start < raw.length; start += 768) {
          const rgba = new Uint8ClampedArray(1024);
          for (let i = 0, j = 0; i < 768; i += 3, j += 4) {
            rgba.set(raw.subarray(start + i, start + i + 3), j);
            rgba[j + 3] = 255;
          }
          const image = await createImageBitmap(new ImageData(rgba, 16, 16));
          try { frames.push(await detector.process(image, frames.length * 500)); }
          finally { image.close(); }
        }
        if (${gpu}) {
          // At a zero score only the GPU fixture reports a detection.
          const image = await createImageBitmap(new ImageData(Uint8ClampedArray.of(64, 0, 0, 255), 1, 1));
          try {
            if ((await detector.process(image, frames.length * 500)).length !== 1) throw Error('Expected WebGL GPU engine');
          } finally { image.close(); }
        }
      } finally { await detector.dispose(); await release(); }
      if ((await engineKeys()).length !== 0) throw Error('Idle engine file was not collected');
      let pose;
      const poseModel = ${JSON.stringify(pose?.model ?? null)};
      if (poseModel) {
        const { createBrowserCore } = await import('@apps/models/browser-core');
        const { getBundledWasm } = await import('@apps/models/catalog');
        phase = 'read pose ZIP';
        const poseArchive = await (await fetchFixture('/pose.zip')).arrayBuffer();
        phase = 'install pose ZIP';
        await storage.importPackage('zip', new Blob([poseArchive]));
        const core = createBrowserCore(openAnalysisDetector);
        const session = await core.video.open(await (await fetchFixture('/pose.mp4')).blob());
        const progress = [];
        const detach = core.analysis.onProgress(index => progress.push(index));
        try {
          phase = 'analyze with installed pose model';
          const { results } = await core.analysis.runSession(session.id, 'pose', poseModel);
          const info = await core.video.wait(session.id);
          detach();
          const defaultModel = getBundledWasm(poseModel, 'pose');
          let sharedBundleVerified = false;
          if (defaultModel?.manifest.engine) {
            phase = 'reuse installed engine in bundled pose model';
            const { createWasmDetector, invalidateBrowserWasmModels } = await import('@apps/models/wasm-detector');
            const { engineAssetKeys } = await import('@apps/models/storage/engine-files');
            const bundledKeys = engineAssetKeys(defaultModel.manifest);
            const storedKeys = await engineKeys();
            if ([...bundledKeys.values()].every(key => storedKeys.includes(key))) {
              await invalidateBrowserWasmModels();
              const shared = createWasmDetector(defaultModel.manifest, path => {
                if (bundledKeys.has(path)) throw Error('Shared engine unexpectedly requested: ' + path);
                return defaultModel.asset(path);
              }, true);
              try { await shared.initialize(); sharedBundleVerified = true; }
              finally { await shared.dispose(); }
            }
          }
          await storage.remove(poseModel);
          if ((await storage.list()).some(model => model.id === poseModel)) throw Error('Installed pose model was not removed');
          if (getBundledWasm(poseModel, 'pose')) {
            phase = 'analyze with bundled pose model';
            const bundled = await core.analysis.runSession(session.id, 'pose', poseModel);
            pose = { results, info, progress, bundled: bundled.results, sharedBundleVerified };
          } else {
            pose = { results, info, progress, sharedBundleVerified };
          }
        } finally { detach(); core.video.close(session.id); }
      }
      await post({ frames, pose });
    } catch (error) { await post({ error: phase + ': ' + String(error) }); }
  `);
  await server.listen();
  const { port } = server.httpServer.address();
  const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const executable = process.env.CV_VAL_CHROME ?? (existsSync(macChrome) ? macChrome : 'chromium');
  browser = spawn(executable, ['--headless', '--no-first-run', `--user-data-dir=${path.join(temp, 'profile')}`,
    `http://127.0.0.1:${port}/fixture`], { stdio: 'ignore' });
  browser.on('error', error => reply({ error: error.message }));
  browser.on('exit', code => reply({ error: `Browser exited (${code})` }));
  timer = setTimeout(() => reply({ error: 'Browser verification timed out' }), pose ? 90_000 : 45_000);
  const output = await result;
  assert(!output.error, output.error);
  assert.deepEqual(output.frames, frames);
  if (gpu) console.log('Same ZIP ran WebGL in Chrome and CPU fallback in CLI');
  if (pose) {
    const { results, info, progress } = output.pose;
    assert.equal(info.backend, 'webcodecs');
    assert.equal(info.complete, true);
    assert.equal(info.frameCount, pose.frames.length);
    assert.equal(results.length, pose.frames.length);
    assert.deepEqual(progress, [0, 1, 2, 3]);
    const tolerance = 0.03; // Allows for differences between browser and CLI YUV-to-RGB conversion.
    let maxError = 0;
    function compare(actual, expected, field) {
      if (typeof expected === 'number') {
        assert.equal(typeof actual, 'number');
        const error = Math.abs(actual - expected);
        maxError = Math.max(maxError, error);
      } else if (expected === null) {
        assert.equal(actual, null, field);
      } else {
        assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), field);
        for (const key of Object.keys(expected)) compare(actual[key], expected[key], `${field}.${key}`);
      }
    }
    compare(results, pose.frames, 'installed');
    const bundled = existsSync(path.join(root, 'public/external/models/v2', pose.model, 'manifest.json'));
    const installedMaxError = maxError;
    maxError = 0;
    if (bundled) compare(output.pose.bundled, pose.frames, 'bundled');
    console.log(JSON.stringify({ poseFrames: results.length, installedMaxError,
      bundledMaxError: bundled ? maxError : null, tolerance, progress, bundled,
      sharedBundleVerified: output.pose.sharedBundleVerified }));
    assert(installedMaxError <= tolerance, `Installed pose coordinate error ${installedMaxError} exceeds ${tolerance}`);
    if (bundled) assert(maxError <= tolerance, `Bundled pose coordinate error ${maxError} exceeds ${tolerance}`);
  }
  console.log('CLI and web Wasm inference match, shared engine storage, FFmpeg decoding and rejected replacements verified');
} finally {
  clearTimeout(timer);
  if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
    const exited = new Promise(resolve => browser.once('close', resolve));
    browser.kill();
    await exited;
  }
  await server?.close();
  await rm(browserScript, { recursive: true, force: true });
  await rm(temp, { recursive: true, force: true, maxRetries: 5 });
}
