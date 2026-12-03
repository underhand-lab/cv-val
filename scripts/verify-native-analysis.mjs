import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const [executable, runtime, mode] = process.argv.slice(2);
if (!executable || !runtime) throw new Error('Expected service and ONNX runtime paths');
const temp = await mkdtemp(path.join(tmpdir(), 'cvval-native-client-'));
let client;
try {
  const bundle = path.join(temp, 'client.mjs');
  await build({ stdin: { resolveDir: process.cwd(), contents: `
    export * from './frontend/desktop/electron/native-analysis';
    export * from './frontend/desktop/electron/native-model-analysis';
    export * from './frontend/desktop/electron/models/store';
    export * from './backend/javascript/packages/cv-val/cli/adapters/model-resolver';
  ` }, bundle: true, platform: 'node', format: 'esm', outfile: bundle,
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
  const { NativeAnalysis, analyzeNativeModel, ModelStore, ModelResolver } = await import(pathToFileURL(bundle).href);
  client = new NativeAnalysis(executable, runtime, mode === 'legacy' ? [] : ['service']);
  const file = path.join(temp, 'frames');
  const pts = Buffer.alloc(8);
  pts.writeDoubleLE(12.5);
  await writeFile(file, Buffer.alloc(4 * 2 * 3, 64));
  await writeFile(`${file}.pts`, pts);
  await writeFile(`${file}.end`, '{}');
  const cache = { file, video: { width: 4, height: 2 } };
  const model = path.resolve('public/external/models/v3/yolo11n-ball');
  for (let i = 0; i < 2; i++) {
    const progress = [];
    const result = await client.run(model, cache, undefined, current => progress.push(current));
    assert.equal(result.pipeline.packageId, 'yolo11n-ball');
    assert.deepEqual(progress, [0, 1]);
  }
  await rm(`${file}.end`);
  await writeFile(`${file}.pts`, Buffer.alloc(0));
  const controller = new AbortController();
  await assert.rejects(client.run(model, cache, controller.signal, current => {
    if (current === 0) controller.abort();
  }), /Processing cancelled/);
  await writeFile(`${file}.pts`, pts);
  await writeFile(`${file}.end`, '{}');
  assert.equal((await client.run(model, cache)).pipeline.packageId, 'yolo11n-ball');
  await assert.rejects(client.run(path.join(temp, 'missing'), cache));
  assert.equal((await client.run(model, cache)).pipeline.packageId, 'yolo11n-ball');
  const storePath = path.join(temp, 'store');
  await mkdir(storePath);
  const store = new ModelStore(storePath);
  await store.install(model, 'folder');
  const resolver = new ModelResolver({ cwd: process.cwd(), modelRoot: path.resolve('public/external/models') });
  assert.equal((await analyzeNativeModel(client, store, resolver, 'yolo11n-ball', cache)).pipeline.packageId, 'yolo11n-ball');
  const version = (await readdir(storePath)).find(name => name.startsWith('version-'));
  assert.ok(version);
  assert.ok(!(await readdir(path.join(storePath, version))).some(name => name.startsWith('.lease-')));
  await assert.rejects(analyzeNativeModel(client, store, resolver, 'yolo11n-ball', { ...cache, file: path.join(temp, 'missing') }));
  assert.ok(!(await readdir(path.join(storePath, version))).some(name => name.startsWith('.lease-')));
  await rm(`${file}.end`);
  await writeFile(`${file}.pts`, Buffer.alloc(0));
  let ready;
  const waiting = new Promise(resolve => { ready = resolve; });
  const running = analyzeNativeModel(client, store, resolver, 'yolo11n-ball', cache, undefined, current => { if (current === 0) ready(); });
  await waiting;
  await store.install(model, 'folder');
  await access(path.join(storePath, version));
  await writeFile(`${file}.pts`, pts);
  await writeFile(`${file}.end`, '{}');
  assert.equal((await running).pipeline.packageId, 'yolo11n-ball');
  await assert.rejects(access(path.join(storePath, version)));

  const nextVersion = (await readdir(storePath)).find(name => name.startsWith('version-'));
  await rm(`${file}.end`);
  await writeFile(`${file}.pts`, Buffer.alloc(0));
  let readyCancel;
  const waitingCancel = new Promise(resolve => { readyCancel = resolve; });
  const cancelInstalled = new AbortController();
  const cancelling = analyzeNativeModel(client, store, resolver, 'yolo11n-ball', cache, cancelInstalled.signal,
    current => { if (current === 0) readyCancel(); });
  const cancellation = assert.rejects(cancelling, /Processing cancelled/);
  await waitingCancel;
  await store.remove('yolo11n-ball');
  await access(path.join(storePath, nextVersion));
  cancelInstalled.abort();
  await cancellation;
  await assert.rejects(access(path.join(storePath, nextVersion)));
  console.log('Native analysis adapter passed');
} finally {
  client?.close();
  await rm(temp, { recursive: true, force: true });
}
