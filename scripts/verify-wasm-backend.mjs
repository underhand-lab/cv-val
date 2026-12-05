import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, writeFile, readFile, rm, stat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';

const temp = await mkdtemp(path.join(tmpdir(), 'cvval-wasm-stage2-'));
try {
  const options = { bundle: true, platform: 'node', format: 'esm',
    banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" } };
  await build({ ...options, entryPoints: ['backend/javascript/packages/cv-val/cli/wasm/worker.ts'], outfile: path.join(temp, 'worker.mjs') });
  await build({ ...options, stdin: { resolveDir: process.cwd(), contents: `
    export { loadInstalledWasm } from './backend/javascript/models/shared/wasm/load-installed';
    export { ModelStore } from './frontend/desktop/electron/models/store';
    export { validateEngineLink } from './backend/javascript/models/shared/wasm/module';
    export { WasmSessionCache } from './backend/javascript/models/shared/wasm/cache';
    export { workerHandler } from './backend/javascript/models/shared/wasm/worker-protocol';
    export { readWasmManifest, verifyWasmPackage } from './backend/javascript/models/shared/wasm/package';
    export { runWasmModel } from './backend/javascript/models/shared/wasm/runner';
    export { createNodeWasmWorker } from './backend/javascript/packages/cv-val/cli/wasm/node';
    export { verifyWasmZip } from './backend/javascript/packages/cv-val/cli/wasm/package';
  ` }, outfile: path.join(temp, 'api.mjs') });
  const { loadInstalledWasm, ModelStore, validateEngineLink, WasmSessionCache, readWasmManifest, verifyWasmPackage,
    runWasmModel, createNodeWasmWorker, verifyWasmZip, workerHandler } = await import(path.join(temp, 'api.mjs'));
  const u = n => n < 128 ? [n] : [128 | n % 128, ...u(Math.floor(n / 128))];
  const vec = xs => [...u(xs.length), ...xs.flat()];
  const name = s => vec(Array.from(Buffer.from(s)));
  const sec = (id, bytes) => [id, ...u(bytes.length), ...bytes];
  const i = 127, f64 = 124;
  const func = (params, result) => [96, ...vec(params), ...vec(result ? [i] : [])];
  function backend({ loop = false, max = 1, start = false, reset = false, resetTrap = false, initial = 1, linked = false, transfer = false, badExport = false } = {}) {
    const funcs = [[32,0,11],[11],[65,0,11],
      loop ? [3,64,12,0,11,65,0,11] : [65,0,65,2,54,2,0,65,0,11],
      [65,4,11],[65,0,40,2,0,11],[11]];
    funcs[0] = [65,16,11];
    if (linked) funcs[3] = [65,0,65,2,54,2,0,16,0,11];
    if (transfer) funcs[3] = [
      32,0,65,16,65,3,16,1,26,
      65,4,65,4,65,2,16,2,26,
      65,0,65,2,54,2,0,16,0,11,
    ];
    const names = ['cv_alloc','cv_free','cv_init','cv_process','cv_output_ptr','cv_output_len','cv_dispose'];
    if (reset) {
      names.push('cv_reset');
      funcs.push(resetTrap ? [0,11] : [65,0,65,0,54,2,0,65,0,11]);
    }
    return Uint8Array.from([0,97,115,109,1,0,0,0,
      ...sec(1, vec([func([i],true),func([i,i],false),func([i,i],true),func([i,i,i,i,f64],true),func([],true),func([],false),func([i,i,i],true)])),
      ...(linked ? sec(2, vec([
        [...name('cvval_engine'), ...name('engine_process'), 0, 4],
        ...(transfer ? ['engine_write', 'engine_read'].map(n => [...name('cvval'), ...name(n), 0, 6]) : []),
      ])) : []),
      ...sec(3, vec([0,1,2,3,4,4,5,...(reset ? [4] : [])])),
      ...sec(5, [1,1,...u(initial),...u(max)]),
      ...sec(7, vec([[...name('memory'),2,0], ...names.map((n, j) => [...name(n),0,(badExport && n === 'cv_output_len' ? 6 : j) + Number(linked) + (transfer ? 2 : 0)])])),
      ...(start ? sec(8, [6]) : []),
      ...sec(10, vec(funcs.map(bytes => [...u(bytes.length + 1),0,...bytes]))),
      ...(transfer ? [] : sec(11,[1,0,65,4,11,2,91,93]))]);
  }
  function packageFiles(wasm, { corrupt = false, reuse } = {}) {
    const files = new Map([['assets/backend.wasm', wasm], ['assets/model.bin', Uint8Array.of(1)]]);
    const manifest = { schemaVersion: 2, id: 'test-model', version: '1.0.0', label: 'Test', resultType: 'ball',
      backend: { abiVersion: 1, path: 'assets/backend.wasm', reuse }, model: 'assets/model.bin',
      files: [...files].map(([path, data]) => ({ path, size: data.length,
        sha256: corrupt && path.endsWith('.bin') ? '0'.repeat(64) : createHash('sha256').update(data).digest('hex') })) };
    files.set('manifest.json', new TextEncoder().encode(JSON.stringify(manifest)));
    return files;
  }
  function engineFixture({ result = true, max = 1 } = {}) {
    return Uint8Array.from([0,97,115,109,1,0,0,0,
      ...sec(1, vec([func([], result)])),
      ...sec(3, vec([0])),
      ...sec(5, [1,1,1,...u(max)]),
      ...sec(7, vec([[...name('engine_process'),0,0], [...name('memory'),2,0]])),
      ...sec(10, vec([result ? [4,0,65,0,11] : [2,0,11]]))]);
  }
  const bridge = backend({ linked: true });
  const symbols = ['engine_process'];
  await validateEngineLink(bridge, engineFixture(), symbols);
  await assert.rejects(validateEngineLink(backend({ linked: true, badExport: true }), engineFixture(), symbols), WebAssembly.LinkError);
  await assert.rejects(validateEngineLink(bridge, engineFixture({ result: false }), symbols), WebAssembly.LinkError);
  await assert.rejects(validateEngineLink(bridge, engineFixture({ max: 8192 }), symbols), /Combined Wasm memory/);
  await assert.rejects(validateEngineLink(bridge, engineFixture(), []), /Unsupported Wasm import/);
  const storeRoot = path.join(temp, 'store');
  const store = new ModelStore(storeRoot);
  const otherStore = new ModelStore(storeRoot);
  const enginePathForInstall = 'assets/engine.wasm';
  const engineBytes = engineFixture();
  const engineHash = createHash('sha256').update(engineBytes).digest('hex');
  const ids = ['first-engine-model', 'second-engine-model'];
  await Promise.all(ids.map(async (id, index) => {
    const folder = path.join(temp, id);
    const modelFiles = packageFiles(bridge);
    const manifest = JSON.parse(new TextDecoder().decode(modelFiles.get('manifest.json')));
    manifest.id = id;
    manifest.engine = { abiVersion: 1, cpu: enginePathForInstall, functions: symbols };
    manifest.files.push({ path: enginePathForInstall, size: engineBytes.length, sha256: engineHash });
    modelFiles.set('manifest.json', new TextEncoder().encode(JSON.stringify(manifest)));
    modelFiles.set(enginePathForInstall, engineBytes);
    await mkdir(path.join(folder, 'assets'), { recursive: true });
    for (const [name, bytes] of modelFiles) await writeFile(path.join(folder, name), bytes);
    await (index === 0 ? store : otherStore).install(folder, 'folder');
  }));
  assert.deepEqual((await store.list()).map(model => model.id).sort(), ids);
  const sharedEngine = path.join(storeRoot, 'engines', engineHash);
  assert.equal((await stat(sharedEngine)).nlink, 3);
  const replacement = path.join(temp, ids[0]);
  await writeFile(path.join(replacement, enginePathForInstall), Uint8Array.from(engineBytes, byte => byte ^ 1));
  await assert.rejects(otherStore.install(replacement, 'folder'), /SHA-256/);
  await writeFile(path.join(replacement, enginePathForInstall), engineBytes);
  assert.deepEqual((await store.list()).map(model => model.id).sort(), ids);
  assert.equal((await stat(sharedEngine)).nlink, 3);
  const lease = await store.acquire('first-engine-model', process.pid);
  await otherStore.remove('first-engine-model');
  await otherStore.remove('second-engine-model');
  assert.equal((await stat(sharedEngine)).nlink, 2);
  assert.equal((await stat(store.asset(lease.token, enginePathForInstall))).ino, (await stat(sharedEngine)).ino);
  await store.release(lease.token, process.pid);
  await assert.rejects(stat(sharedEngine), { code: 'ENOENT' });
  const frame = { pixels: Uint8Array.of(255,0,0), width: 1, height: 1, timestampMs: 0 };
  const makeWorker = () => createNodeWasmWorker(new URL('worker.mjs', new URL('file://' + temp + '/')));
  const valid = await verifyWasmPackage(packageFiles(backend()));
  assert.equal(valid.manifest.backend.reuse, undefined);
  const enginePath = 'assets/mediapipe.wasm';
  const engine = { abiVersion: 1, cpu: enginePath, functions: ['engine_process'] };
  const linked = { ...valid.manifest, engine, files: [...valid.manifest.files, {
    path: enginePath, size: 1, sha256: '0'.repeat(64),
  }] };
  assert.deepEqual(readWasmManifest(linked).engine, engine);
  assert.throws(() => readWasmManifest({ ...linked, files: valid.manifest.files }), /Invalid model asset declarations/);
  assert.throws(() => readWasmManifest({ ...linked, engine: { ...engine, cpu: linked.model } }), /Invalid v2/);
  assert.throws(() => readWasmManifest({ ...linked, engine: { ...engine, abiVersion: 2 } }), /Invalid v2/);
  assert.throws(() => readWasmManifest({ ...linked, engine: { ...engine, functions: ['x', 'x'] } }), /Invalid v2/);
  assert.equal((await verifyWasmPackage(packageFiles(backend(), { reuse: 'stateless' }))).manifest.backend.reuse, 'stateless');
  assert.equal((await verifyWasmPackage(packageFiles(backend({ reset: true }), { reuse: 'reset' }))).manifest.backend.reuse, 'reset');
  await assert.rejects(verifyWasmPackage(packageFiles(backend(), { reuse: 'reset' })), /does not export cv_reset/);
  await assert.rejects(verifyWasmPackage(packageFiles(backend(), { reuse: 'unknown' })), /Invalid v2 Wasm model manifest/);
  const packageDir = path.join(temp, 'first-engine-model');
  const manifestForWorker = readWasmManifest(JSON.parse(await readFile(path.join(packageDir, 'manifest.json'), 'utf8')));
  const readInstalled = async name => Uint8Array.from(await readFile(path.join(packageDir, name)));
  const packageAssets = new Map(await Promise.all(
    ['manifest.json', ...manifestForWorker.files.map(file => file.path)]
      .map(async name => [name, await readInstalled(name)]),
  ));
  packageAssets.delete(enginePathForInstall);
  await assert.rejects(verifyWasmPackage(packageAssets), /Unexpected package file list/);
  packageAssets.set('assets/substitute.wasm', engineBytes);
  await assert.rejects(verifyWasmPackage(packageAssets), /Invalid model asset/);
  const bundle = path.join(temp, 'bundle');
  const bundledEngine = path.join(bundle, 'v2', 'engines', engineHash + '.wasm');
  await mkdir(path.dirname(bundledEngine), { recursive: true });
  await writeFile(path.join(bundle, 'v2', 'shared-engines.json'), JSON.stringify([engineHash]));
  for (const valid of [true, false]) {
    const root = path.join(temp, valid ? 'bundle-reuse' : 'bundle-fallback');
    await writeFile(bundledEngine, valid ? engineBytes : Uint8Array.from(engineBytes, byte => byte ^ 1));
    const bundleStore = new ModelStore(root, bundle);
    await bundleStore.install(packageDir, 'folder');
    const lease = await bundleStore.acquire(manifestForWorker.id, process.pid);
    try {
      assert.ok(lease);
      const installed = bundleStore.asset(lease.token, enginePathForInstall);
      assert.deepEqual(Uint8Array.from(await readFile(installed)), engineBytes);
      assert.equal((await stat(installed)).ino === (await stat(bundledEngine)).ino, valid);
    } finally {
      if (lease) await bundleStore.release(lease.token, process.pid);
      await bundleStore.remove(manifestForWorker.id);
    }
    assert.equal((await stat(bundledEngine)).nlink, 1);
  }
  const [linkedModel, concurrentModel] = await Promise.all([
    loadInstalledWasm(manifestForWorker, readInstalled),
    loadInstalledWasm(manifestForWorker, readInstalled),
  ]);
  assert.equal(concurrentModel.engine, linkedModel.engine);
  assert.equal((await loadInstalledWasm(manifestForWorker, readInstalled)).engine, linkedModel.engine);
  const linkedSession = await runWasmModel(linkedModel, makeWorker);
  assert.deepEqual(await linkedSession.process(frame), []);
  await linkedSession.dispose();
  function statefulEngine(max, gpu = false) {
    const body = [
      0,
      ...(gpu ? [16, 0, 26] : []), // Invoke the graphics host import.
      65,8,40,2,0, // Previous call count.
      65,8,65,1,54,2,0,
      65,16,45,0,0,65,255,1,71, // First copied RGB byte must be 255.
      114,11,
    ];
    return Uint8Array.from([0,97,115,109,1,0,0,0,
      ...sec(1, vec([func([], true)])),
      ...(gpu ? sec(2, vec([[...name('gpu'), ...name('probe'), 0, 0]])) : []),
      ...sec(3, vec([0])),
      ...sec(5, [1,1,1,...u(max)]),
      ...sec(7, vec([[...name('engine_process'),0,Number(gpu)], [...name('memory'),2,0]])),
      ...sec(10, vec([[...u(body.length), ...body]])),
      ...sec(11,[1,0,65,4,11,2,91,93])]);
  }
  const transferBridge = backend({ linked: true, transfer: true });
  const transferModel = (bytes, corrupt = false) => {
    const manifest = { ...manifestForWorker, files: manifestForWorker.files.map(file => {
      const data = file.path === enginePathForInstall ? bytes : file.path.endsWith('backend.wasm') ? transferBridge : Uint8Array.of(1);
      return { ...file, size: data.length, sha256: createHash('sha256').update(data).digest('hex') };
    }) };
    return loadInstalledWasm(manifest, async name => {
      if (name === enginePathForInstall) return corrupt ? Uint8Array.from(bytes, (x, idx) => idx === 0 ? x + 1 : x) : bytes;
      if (name.endsWith('backend.wasm')) return transferBridge;
      return Uint8Array.of(1);
    });
  };
  const firstBytes = statefulEngine(1);
  const secondBytes = statefulEngine(2);
  const gpuPath = 'assets/gpu.wasm';
  const withGpu = gpuBytes => {
    const files = new Map([
      ['assets/backend.wasm', transferBridge],
      [enginePathForInstall, firstBytes],
      [gpuPath, gpuBytes],
      [manifestForWorker.model, Uint8Array.of(1)],
    ]);
    const manifest = {
      ...manifestForWorker,
      engine: { ...manifestForWorker.engine, gpu: { path: gpuPath, capability: 'webgl2' } },
      files: Array.from(files, ([path, bytes]) => ({
        path, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
      })),
    };
    return loadInstalledWasm(readWasmManifest(manifest), async path => files.get(path));
  };
  await assert.rejects(withGpu(Uint8Array.of(1, 2, 3)), WebAssembly.CompileError);
  await assert.rejects(withGpu(engineFixture({ result: false })), WebAssembly.LinkError);
  await assert.rejects(withGpu(statefulEngine(8192)), /Combined Wasm memory/);
  const dual = await withGpu(statefulEngine(2, true));
  const fallback = await runWasmModel(dual, makeWorker);
  try {
    assert.deepEqual(await fallback.process(frame), []);
  } finally {
    await fallback.dispose();
  }
  let calls = 0;
  let disposals = 0;
  const responses = [];
  const selected = workerHandler(message => responses.push(message), capability => {
    assert.equal(capability, 'webgl2');
    return {
      imports: { gpu: { probe() { calls++; return 0; } } },
      setMemory(memory) { assert(memory instanceof WebAssembly.Memory); },
      dispose() { disposals++; },
    };
  });
  await selected({ op: 'init', model: dual });
  await selected({ op: 'process', frame });
  await selected({ op: 'dispose' });
  assert.deepEqual(responses.map(message => message.ok), [true, true, true]);
  assert.equal(calls, 1);
  assert.equal(disposals, 1);
  const unsupported = workerHandler(message => responses.push(message), () => ({
    imports: {}, setMemory() {}, dispose() { disposals++; },
  }));
  await unsupported({ op: 'init', model: dual });
  assert.deepEqual(responses.at(-1), { ok: false, error: 'Unsupported Wasm engine import: gpu.probe' });
  assert.equal(disposals, 2);
  await assert.rejects(transferModel(firstBytes, true), /Asset hash mismatch/);
  const [firstModel, secondModel] = [await transferModel(firstBytes), await transferModel(secondBytes)];
  assert.notEqual(firstModel.engine, secondModel.engine);
  const a = await runWasmModel(firstModel, makeWorker);
  const b = await runWasmModel(secondModel, makeWorker);
  const aFresh = await runWasmModel(firstModel, makeWorker);
  try {
    assert.deepEqual(await a.process(frame), []);
    assert.deepEqual(await b.process(frame), []);
    assert.deepEqual(await aFresh.process(frame), []);
    await assert.rejects(a.process({ ...frame, timestampMs: 1 }), /Invalid Wasm error output/);
    await assert.rejects(b.process({ ...frame, timestampMs: 1 }), /Invalid Wasm error output/);
  } finally {
    await Promise.all([a.dispose(), b.dispose(), aFresh.dispose()]);
  }
  const session = await runWasmModel(valid, makeWorker);
  assert.deepEqual(await session.process(frame), []);
  await assert.rejects(session.process(frame), /Invalid Wasm frame/);
  await assert.rejects(session.process(frame), /closed/);
  const disposable = await runWasmModel(valid, makeWorker);
  await disposable.dispose();
  await assert.rejects(disposable.process(frame), /closed/);
  await assert.rejects(verifyWasmPackage(packageFiles(backend({ max: 8193 }))), /memory exceeds/);
  await assert.rejects(verifyWasmPackage(packageFiles(backend({ start: true }))), /start functions/);
  await assert.rejects(verifyWasmPackage(packageFiles(backend(), { corrupt: true })), /hash mismatch/);
  const cache = new WasmSessionCache();
  let loads = 0;
  const open = (model, signal) => cache.acquire(model.manifest, async () => { loads++; return model; }, makeWorker, signal);
  const execute = async (model, signal) => {
    const start = performance.now();
    const job = await open(model, signal);
    const ready = performance.now();
    assert.deepEqual(await job.process(frame), []);
    const firstFrame = performance.now();
    await job.dispose();
    return { openMs: +(ready - start).toFixed(2), firstFrameMs: +(firstFrame - ready).toFixed(2) };
  };
  const stateless = await verifyWasmPackage(packageFiles(backend(), { reuse: 'stateless' }));
  const resettable = await verifyWasmPackage(packageFiles(backend({ reset: true }), { reuse: 'reset' }));
  const cold = await execute(resettable);
  const warm = await execute(resettable);
  console.log('Small reset-capable test backend timings:', { cold, warm });
  assert.equal(loads, 1);
  await execute(stateless);
  await execute(stateless);
  assert.equal(loads, 2); // Same ID/version, but the changed package loads separately.
  const abort = new AbortController();
  const active = await open(stateless, abort.signal);
  abort.abort(new Error('test abort'));
  await assert.rejects(active.process(frame), /closed/);
  await active.dispose();
  await execute(stateless);
  assert.equal(loads, 3);
  await cache.clear();
  await execute(stateless);
  assert.equal(loads, 4);
  await execute(valid);
  await execute(valid);
  assert.equal(loads, 6); // ABI v1 without a reuse declaration stays cold.
  const large = await verifyWasmPackage(packageFiles(backend({ initial: 4096, max: 4096 }), { reuse: 'stateless' }));
  await execute(large);
  await execute(large);
  assert.equal(loads, 8); // Linear memory plus assets exceeds the idle budget.
  const brokenReset = await verifyWasmPackage(packageFiles(backend({ reset: true, resetTrap: true }), { reuse: 'reset' }));
  await execute(brokenReset);
  await assert.rejects(open(brokenReset), /unreachable/);
  await execute(brokenReset);
  assert.equal(loads, 10); // A trapped reset cannot return to the cache.
  await cache.clear();
  const reusableLinked = {
    ...manifestForWorker, backend: { ...manifestForWorker.backend, reuse: 'stateless' },
  };
  const reusableSession = await cache.acquire(reusableLinked,
    () => loadInstalledWasm(reusableLinked, readInstalled), makeWorker);
  assert.deepEqual(await reusableSession.process(frame), []);
  await reusableSession.dispose();
  const differentContract = {
    ...reusableLinked, engine: { ...reusableLinked.engine, functions: ['unrelated'] },
  };
  await assert.rejects(cache.acquire(differentContract,
    () => loadInstalledWasm(differentContract, readInstalled), makeWorker), /Unsupported Wasm import/);
  await cache.clear();
  const looping = await verifyWasmPackage(packageFiles(backend({ loop: true })));
  const timed = await runWasmModel(looping, makeWorker, { timeoutMs: 1000 });
  await assert.rejects(timed.process(frame), /timed out/);
  const controller = new AbortController();
  const cancelled = await runWasmModel(looping, makeWorker, { signal: controller.signal });
  const pending = assert.rejects(cancelled.process(frame), /manual cancellation/);
  controller.abort(new Error('manual cancellation'));
  await pending;
  await mkdir(path.join(temp,'assets'));
  for (const [file, bytes] of packageFiles(backend())) await writeFile(path.join(temp,file), bytes);
  assert.equal(spawnSync('zip', ['-qrD', 'valid.zip', 'manifest.json', 'assets'], { cwd: temp }).status, 0);
  assert.equal((await verifyWasmZip(path.join(temp,'valid.zip'))).manifest.id, 'test-model');
  await writeFile(path.join(temp,'broken.zip'), 'corrupt');
  await assert.rejects(verifyWasmZip(path.join(temp,'broken.zip')));
  console.log('Wasm ZIP, worker inference, rejection, timeout, cancellation, and disposal passed');
} finally {
  await rm(temp, { recursive: true, force: true });
}
