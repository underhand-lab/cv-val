import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const root = process.cwd();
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
  command(process.execPath, [generate('make-red-marker-model.mjs'), temp]);
  const manifest = command(process.execPath, [generate('make-wasm-manifest.mjs'), temp, 'red-marker', 'ball', 'assets/model.bin']);
  await writeFile(path.join(temp, 'manifest.json'), manifest);
  const zip = name => command('zip', ['-qrD', name, 'manifest.json', 'assets'], { cwd: temp });
  zip('model.zip');
  assert.equal(run(['models', '--add-model', 'model.zip']).summary.installed.id, 'red-marker');
  const nextManifest = { ...JSON.parse(manifest), version: '1.1.0' };
  await writeFile(path.join(temp, 'manifest.json'), JSON.stringify(nextManifest));
  zip('replacement.zip');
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

  let reply;
  const result = new Promise(resolve => { reply = resolve; });
  server = await createServer({
    configFile: false,
    server: { host: '127.0.0.1', port: 0 },
    optimizeDeps: { noDiscovery: true, include: ['ajv', '@tensorflow/tfjs', '@mediapipe/tasks-vision', '@capacitor/core', '@capacitor/filesystem', 'hash-wasm', '@zip.js/zip.js'] },
    resolve: { alias: Object.fromEntries(['@shared', '@apps', '@cv-val'].map(name =>
      [name, path.join(root, name === '@cv-val' ? '@packages/cv-val' : name)])) },
    plugins: [{ name: 'wasm-platform-fixture', configureServer({ middlewares }) {
      middlewares.use(async (request, response, next) => {
        const url = request.url;
        if (url === '/fixture') {
          response.setHeader('Content-Type', 'text/html');
          response.end(`<script type="module" src="/${path.relative(root, browserScript)}/index.ts"></script>`);
        } else if (url === '/pixels') response.end(raw);
        else if (['/model.zip', '/replacement.zip', '/corrupt.zip'].includes(url)) response.end(await readFile(path.join(temp, url.slice(1))));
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
    try {
      const { getModelStorage, openAnalysisDetector } = await import('@apps/models/desktop');
      const storage = getModelStorage();
      const install = async path => storage.importPackage('zip', await (await fetch(path)).blob());
      await install('/model.zip');
      await install('/replacement.zip');
      let rejected = false;
      try { await install('/corrupt.zip'); } catch { rejected = true; }
      if (!rejected || !(await storage.list()).some(model => model.id === 'red-marker' && model.version === '1.1.0')) throw Error('Replacement validation failed');
      const { detector, release } = await openAnalysisDetector('ball', 'red-marker');
      const raw = new Uint8Array(await (await fetch('/pixels')).arrayBuffer());
      const frames = [];
      await detector.initialize();
      try {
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
      } finally { await detector.dispose(); await release(); }
      await post({ frames });
    } catch (error) { await post({ error: String(error) }); }
  `);
  await server.listen();
  const { port } = server.httpServer.address();
  const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const executable = process.env.CV_VAL_CHROME ?? (existsSync(macChrome) ? macChrome : 'chromium');
  browser = spawn(executable, ['--headless', '--no-first-run', `--user-data-dir=${path.join(temp, 'profile')}`,
    `http://127.0.0.1:${port}/fixture`], { stdio: 'ignore' });
  browser.on('error', error => reply({ error: error.message }));
  browser.on('exit', code => reply({ error: `Browser exited (${code})` }));
  timer = setTimeout(() => reply({ error: 'Browser verification timed out' }), 45_000);
  const output = await result;
  assert(!output.error, output.error);
  assert.deepEqual(output.frames, frames);
  console.log('CLI and web Wasm inference match, FFmpeg decoding and rejected replacements verified');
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
