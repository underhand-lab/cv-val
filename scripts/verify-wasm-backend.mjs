import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';

const temp = await mkdtemp(path.join(tmpdir(), 'cvval-wasm-stage2-'));
try {
  const options = { bundle: true, platform: 'node', format: 'esm',
    banner: { js: "import {createRequire} from 'node:module'; const require = createRequire(import.meta.url);" } };
  await build({ ...options, entryPoints: ['@packages/cv-val/cli/wasm/worker.ts'], outfile: path.join(temp, 'worker.mjs') });
  await build({ ...options, stdin: { resolveDir: process.cwd(), contents: `
    export { verifyWasmPackage } from './@shared/models/wasm/package';
    export { runWasmModel } from './@shared/models/wasm/runner';
    export { createNodeWasmWorker } from './@packages/cv-val/cli/wasm/node';
    export { verifyWasmZip } from './@packages/cv-val/cli/wasm/package';
  ` }, outfile: path.join(temp, 'api.mjs') });
  const { verifyWasmPackage, runWasmModel, createNodeWasmWorker, verifyWasmZip } = await import(path.join(temp, 'api.mjs'));
  const u = n => n < 128 ? [n] : [128 | n % 128, ...u(Math.floor(n / 128))];
  const vec = xs => [...u(xs.length), ...xs.flat()];
  const name = s => vec(Array.from(Buffer.from(s)));
  const sec = (id, bytes) => [id, ...u(bytes.length), ...bytes];
  const i = 127, f64 = 124;
  const func = (params, result) => [96, ...vec(params), ...vec(result ? [i] : [])];
  function backend({ loop = false, max = 1, start = false } = {}) {
    const funcs = [[32,0,11],[11],[65,0,11],
      loop ? [3,64,12,0,11,65,0,11] : [65,0,65,2,54,2,0,65,0,11],
      [65,4,11],[65,0,40,2,0,11],[11]];
    funcs[0] = [65,16,11];
    const names = ['cv_alloc','cv_free','cv_init','cv_process','cv_output_ptr','cv_output_len','cv_dispose'];
    return Uint8Array.from([0,97,115,109,1,0,0,0,
      ...sec(1, vec([func([i],true),func([i,i],false),func([i,i],true),func([i,i,i,i,f64],true),func([],true),func([],false)])),
      ...sec(3, vec([0,1,2,3,4,4,5])),
      ...sec(5, [1,1,1,...u(max)]),
      ...sec(7, vec([[...name('memory'),2,0], ...names.map((n, j) => [...name(n),0,j])])),
      ...(start ? sec(8, [6]) : []),
      ...sec(10, vec(funcs.map(bytes => [...u(bytes.length + 1),0,...bytes]))),
      ...sec(11,[1,0,65,4,11,2,91,93])]);
  }
  function packageFiles(wasm, { corrupt = false } = {}) {
    const files = new Map([['assets/backend.wasm', wasm], ['assets/model.bin', Uint8Array.of(1)]]);
    const manifest = { schemaVersion: 2, id: 'test-model', version: '1.0.0', label: 'Test', resultType: 'ball',
      backend: { abiVersion: 1, path: 'assets/backend.wasm' }, model: 'assets/model.bin',
      files: [...files].map(([path, data]) => ({ path, size: data.length,
        sha256: corrupt && path.endsWith('.bin') ? '0'.repeat(64) : createHash('sha256').update(data).digest('hex') })) };
    files.set('manifest.json', new TextEncoder().encode(JSON.stringify(manifest)));
    return files;
  }
  const frame = { pixels: Uint8Array.of(255,0,0), width: 1, height: 1, timestampMs: 0 };
  const makeWorker = () => createNodeWasmWorker(new URL('worker.mjs', new URL('file://' + temp + '/')));
  const valid = await verifyWasmPackage(packageFiles(backend()));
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
