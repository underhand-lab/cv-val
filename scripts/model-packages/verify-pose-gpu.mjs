import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [directory = 'out/pose-wasm-probe/gpu', rgb = 'out/pose-wasm-probe/pose-reference.rgb', baseline] =
  process.argv.slice(2);
const assets = {
  '/probe.mjs': [fileURLToPath(new URL('./probe-pose-gpu-worker.mjs', import.meta.url)), 'text/javascript'],
  '/pose_probe.mjs': [path.join(directory, 'pose_probe.mjs'), 'text/javascript'],
  '/pose_probe.wasm': [path.join(directory, 'pose_probe.wasm'), 'application/wasm'],
  '/pose_landmarker_lite.task': ['public/external/models/mediapipe/pose_landmarker_lite.task', 'application/octet-stream'],
  '/pose-reference.rgb': [rgb, 'application/octet-stream'],
};
await Promise.all(Object.values(assets).map(([file]) => access(file)));

const { promise, resolve } = Promise.withResolvers();
const server = createServer(async (request, response) => {
  try {
    if (request.method === 'POST' && request.url === '/result') {
      const chunks = [];
      let length = 0;
      for await (const chunk of request) {
        length += chunk.length;
        if (length > 256 * 1024) throw Error('Pose GPU report is too large');
        chunks.push(chunk);
      }
      resolve(JSON.parse(Buffer.concat(chunks).toString()));
      response.end();
    } else if (request.url === '/') {
      response.setHeader('Content-Type', 'text/html');
      response.end(`<!doctype html><meta charset="utf-8"><script type="module">
        const worker = new Worker('/probe.mjs', { type: 'module' });
        const report = result => fetch('/result', { method: 'POST', body: JSON.stringify(result) });
        worker.onmessage = ({ data }) => report(data);
        worker.onerror = event => report({ error: event.message });
      </script>`);
    } else if (request.method === 'GET' && Object.hasOwn(assets, request.url)) {
      const [file, type] = assets[request.url];
      response.setHeader('Content-Type', type);
      const stream = createReadStream(file);
      stream.on('error', error => response.destroy(error));
      stream.pipe(response);
    } else {
      response.writeHead(404).end();
    }
  } catch (error) {
    response.writeHead(400).end();
    resolve({ error: String(error) });
  }
});

const profile = await mkdtemp(path.join(tmpdir(), 'cvval-pose-gpu-'));
let browser;
let timer;
try {
  await new Promise((listen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', listen);
  });
  const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const executable = process.env.CV_VAL_CHROME ?? (existsSync(macChrome) ? macChrome : 'chromium');
  browser = spawn(executable, ['--headless', '--no-first-run', `--user-data-dir=${profile}`,
    `http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore' });
  browser.on('error', error => resolve({ error: String(error) }));
  browser.on('close', code => resolve({ error: `Chrome exited (${code})` }));
  timer = setTimeout(() => resolve({ error: 'GPU verification timed out' }), 90_000);
  const result = await promise;
  console.log(JSON.stringify(result));
  assert.ok(!result.error, result.error);
  assert.equal(result.first.values.length, 33 * 7);
  assert.equal(result.second.values.length, 33 * 7);
  assert.ok(result.renderer, 'WebGL renderer was not reported');
  if (baseline) {
    const [, first, second] = JSON.parse(await readFile(baseline, 'utf8'));
    const maxError = { points: 0, world: 0, scores: 0 };
    for (const [actual, cpu] of [[result.first.values, first], [result.second.values, second]]) {
      for (let joint = 0; joint < 33; joint++) {
        const expected = [...cpu.points[joint], ...cpu.world[joint], cpu.scores[joint]];
        for (const [axis, value] of expected.entries()) {
          const part = axis < 3 ? 'points' : axis < 6 ? 'world' : 'scores';
          maxError[part] = Math.max(maxError[part], Math.abs(actual[joint * 7 + axis] - value));
        }
      }
    }
    const tolerance = 0.01;
    console.log(JSON.stringify({ maxError, tolerance }));
    assert(Object.values(maxError).every(value => value <= tolerance), 'GPU output exceeds CPU tolerance');
  }
} finally {
  clearTimeout(timer);
  if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
    const closed = new Promise(resolve => browser.once('close', resolve));
    browser.kill();
    await closed;
  }
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
