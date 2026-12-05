import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const root = process.cwd();
const modelId = process.env.CV_VAL_TEST_MODEL ?? 'yolo11n-ball';
const simple = process.env.CV_VAL_TEST_SIMPLE === '1';
const nativeGpu = process.env.CV_VAL_TEST_GPU === '1';
const contextTest = process.env.CV_VAL_TEST_CONTEXT === '1';
const temp = await mkdtemp(path.join(os.tmpdir(), 'cvval-web-pipeline-'));
const script = path.join(root, 'out', `web-pipeline-${process.pid}.js`);
let server, remote, browser, timer;
try {
  const manifest = JSON.parse(await readFile(path.join(root, 'public/external/models/v3', modelId, 'manifest.json'), 'utf8'));
  const contextModel = contextTest ? gunzipSync(await readFile('scripts/fixtures/webgl-context.onnx.gz')) : undefined;
  if (contextModel) {
    const model = manifest.files.find(file => file.path === 'assets/model.onnx');
    model.size = contextModel.length;
    model.sha256 = createHash('sha256').update(contextModel).digest('hex');
  }
  const schemaPath = Object.values(manifest.targets)[0].schema;
  const schema = await readFile(path.join(root, 'public/external/models/v3', modelId, schemaPath));
  remote = createHttpServer((request, response) => {
    if (request.url !== '/blocked') response.setHeader('Access-Control-Allow-Origin', '*');
    response.end(request.url === '/corrupt' ? Buffer.from(schema.map((byte, i) => i === 0 ? byte ^ 1 : byte)) : schema);
  });
  await new Promise((resolve, reject) => remote.listen(0, '127.0.0.1', resolve).once('error', reject));
  const remoteUrl = `http://127.0.0.1:${remote.address().port}`;
  const schemaFile = manifest.files.find(file => file.path === schemaPath);
  await writeFile(script, `
    const logs = [], original = console.info;
    console.info = (...args) => { logs.push(args.map(String).join(' ')); original(...args); };
    window.api = { models: {
      async acquire(id) {
        const baseUrl = new URL('/cv-val/external/models/v3/' + id + '/', location.href).href;
        const response = await fetch(baseUrl + 'manifest.json');
        if (!response.ok) throw Error('Missing test manifest: ' + id);
        return { token: id, baseUrl, model: { pipeline: ${contextTest ? JSON.stringify(manifest) : 'await response.json()'} } };
      },
      async release() {},
    } };
    try {
      const { runBrowserPipeline } = await import('/cv-val/frontend/shared/apps/browser-analysis/browser-pipeline.ts');
      const canvas = new OffscreenCanvas(64, 64), ctx = canvas.getContext('2d');
      ctx.fillStyle = 'black'; ctx.fillRect(0, 0, 64, 64);
      const bitmap = canvas.transferToImageBitmap();
      const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
      const debug = gl?.getExtension('WEBGL_debug_renderer_info');
      const graphics = gl ? { vendor: gl.getParameter(debug?.UNMASKED_VENDOR_WEBGL ?? gl.VENDOR), renderer: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) } : null;
      const results = {};
      let baseline;
      for (const id of [${JSON.stringify(modelId)}]) {
        const progress = [];
        const pipeline = await runBrowserPipeline(id, async i => i < 2 ? { bitmap, timestampMs: i * 40 } : undefined,
          value => progress.push(value), new AbortController().signal);
        results[id] = { count: pipeline.frames.length, progress, timestamps: pipeline.frames.map(frame => frame.timestampUs) };
        baseline = pipeline;
      }
      if (!${simple}) {
      const NativeWorker = window.Worker;
      let fakeNext = true;
      window.Worker = class {
        constructor(...args) { this.worker = new NativeWorker(...args); this.fake = fakeNext; fakeNext = false; }
        postMessage(message, transfer) {
          if (!this.fake) {
            this.worker.onmessage = event => this.onmessage?.(event);
            this.worker.onerror = event => this.onerror?.(event);
            this.worker.onmessageerror = event => this.onmessageerror?.(event);
            return this.worker.postMessage(message, transfer);
          }
          queueMicrotask(() => {
            const data = 'manifest' in message ? { value: baseline.targets } : message.frameIndex === 0
              ? { value: baseline.frames[0].targets } : { error: 'simulated accelerated provider failure', retryProvider: true };
            this.onmessage?.({ data });
          });
        }
        terminate() { this.worker.terminate(); }
      };
      const indices = [], progress = [];
      const retried = await runBrowserPipeline(${JSON.stringify(modelId)}, async i => {
        indices.push(i); return i < 2 ? { bitmap, timestampMs: i * 40 } : undefined;
      }, value => progress.push(value), new AbortController().signal);
      results.retry = { count: retried.frames.length, timestamps: retried.frames.map(frame => frame.timestampUs), progress, indices };
      fakeNext = true;
      const controller = new AbortController();
      let cancelled = false;
      try {
        await runBrowserPipeline(${JSON.stringify(modelId)}, async i => i < 2 ? { bitmap, timestampMs: i * 40 } : undefined,
          value => { if (value === 1) controller.abort(); }, controller.signal);
      } catch { cancelled = controller.signal.aborted; }
      window.Worker = NativeWorker;
      if (!cancelled) throw Error('Cancellation was not propagated');
      const { verifyAssetHash } = await import('/cv-val/backend/javascript/models/shared/wasm/compile-package.ts');
      const asset = ${JSON.stringify(schemaFile)};
      const remote = ${JSON.stringify(remoteUrl)};
      await verifyAssetHash(asset, new Uint8Array(await (await fetch(remote + '/ok')).arrayBuffer()));
      let corrupt = false, blocked = false;
      try { await verifyAssetHash(asset, new Uint8Array(await (await fetch(remote + '/corrupt')).arrayBuffer())); } catch { corrupt = true; }
      try { await fetch(remote + '/blocked'); } catch { blocked = true; }
      if (!corrupt || !blocked) throw Error('Remote hash or CORS enforcement failed');
      }
      await fetch('/cv-val/__result', { method:'POST', body:JSON.stringify({results, logs, graphics}) });
    } catch(error) {
      await fetch('/cv-val/__result', { method:'POST', body:JSON.stringify({error:String(error), logs}) });
    }
  `);
  let resolveResult;
  const result = new Promise(resolve => { resolveResult = resolve; });
  server = await createServer({ mode: 'web', server: { host: '127.0.0.1', port: 0 },
    optimizeDeps: { noDiscovery: true, include: ['@capacitor/core', 'ajv', 'onnxruntime-web/wasm', 'onnxruntime-web/webgl', 'onnxruntime-web/webgpu'] }, plugins: [{
    name: 'webgl-context-injection', enforce: 'pre', transform(code, id) {
      if (!contextTest || !id.includes('/pipeline-worker.ts')) return;
      const capture = `const originalGetContext = OffscreenCanvas.prototype.getContext; const testContexts = [];
        OffscreenCanvas.prototype.getContext = function(...args) { const context = originalGetContext.apply(this, args); if (context && (args[0] === 'webgl' || args[0] === 'webgl2')) testContexts.push(context); return context; };\n`;
      return capture + code.replace("    active = true;", "    if ('frameIndex' in data && data.frameIndex === 1) for (const context of testContexts) context.getExtension('WEBGL_lose_context')?.loseContext();\n    active = true;");
    },
  }, {
    name: 'native-web-probe', configureServer({ middlewares }) {
      middlewares.use((request, response, next) => {
        const url = request.url ?? '';
        if (contextModel && url.endsWith('/assets/model.onnx')) {
          response.setHeader('Content-Type', 'application/octet-stream');
          response.end(contextModel);
        } else if (url.endsWith('/__probe')) {
          response.setHeader('Content-Type', 'text/html');
          response.end(`<script type="module" src="/cv-val/out/${path.basename(script)}"></script>`);
        } else if (url.endsWith('/__result') && request.method === 'POST') {
          let body = ''; request.on('data', chunk => { body += chunk; });
          request.on('end', () => { response.end('ok'); resolveResult(JSON.parse(body)); });
        } else next();
      });
    },
  }] });
  await server.listen();
  const port = server.httpServer.address().port;
  const chrome = process.env.CV_VAL_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (!existsSync(chrome)) throw new Error(`Chrome not found: ${chrome}`);
  browser = spawn(chrome, ['--headless', '--no-first-run', '--no-default-browser-check', ...(nativeGpu ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
    `--user-data-dir=${path.join(temp, 'profile')}`, `http://127.0.0.1:${port}/cv-val/__probe`], { stdio: ['ignore', 'ignore', 'pipe'] });
  let browserError = '';
  browser.stderr.on('data', chunk => { browserError = (browserError + chunk).slice(-4000); });
  browser.on('error', error => resolveResult({ error: error.message }));
  browser.on('exit', code => resolveResult({ error: `Browser exited (${code}): ${browserError}` }));
  timer = setTimeout(() => resolveResult({ error: 'Browser verification timed out' }), 300_000);
  const outcome = await result;
  assert.ifError(outcome.error);
  for (const item of Object.values(outcome.results)) {
    assert.equal(item.count, 2);
    assert.deepEqual(item.timestamps, [0, 40_000]);
    assert.equal(item.progress.at(-1), 2);
  }
  if (contextTest) {
    assert.deepEqual(outcome.results[modelId].progress, [0, 1, 0, 1, 2]);
    assert.ok(outcome.logs.some(line => line.includes('WebGL context lost')));
  }
  if (!simple) {
    assert.deepEqual(outcome.results.retry.indices, [0, 1, 0, 1, 2]);
    assert.ok(outcome.logs.some(line => line.includes('restarting with')), 'Expected unsupported provider to fall back');
  }
  console.log(JSON.stringify(outcome));
} finally {
  clearTimeout(timer);
  if (browser && browser.exitCode === null && browser.signalCode === null) {
    const closed = new Promise(resolve => browser.once('exit', resolve));
    browser.kill();
    await closed;
  }
  await server?.close();
  if (remote?.listening) await new Promise(resolve => remote.close(resolve));
  await rm(script, { force: true });
  await rm(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
}
