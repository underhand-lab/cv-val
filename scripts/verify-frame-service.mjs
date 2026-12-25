import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';

const directory = await mkdtemp(path.join(tmpdir(), 'cvval-frame-service-'));
const size = 4 * 2 * 3;
// Replies in small pieces, holds frame 50 back until it is replaced, and exits on frame 60.
const service = `
import { createInterface } from 'node:readline';
let held;
const out = data => process.stdout.write(data);
const send = message => out(JSON.stringify(message) + '\\n');
createInterface({ input: process.stdin }).on('line', async line => {
  const { op, id, index, input } = JSON.parse(line);
  if (op === 'open') {
    if (input === 'bad') return send({ kind: 'error', id, message: 'FRAME_INDEX_UNSUPPORTED|test' });
    return send({ kind: 'opened', id, video: { width: 4, height: 2, fps: 10, duration: 10, frameCount: 100 } });
  }
  if (held) { send({ kind: 'superseded', id: held }); held = undefined; }
  if (index === 50) { held = id; return; }
  if (index === 60) process.exit(3);
  if (index === 70) return send({ kind: 'error', id, message: 'broken frame' });
  const header = JSON.stringify({ kind: 'frame', id, index, timestampMs: 500 + index * 100, bytes: ${size} }) + '\\n';
  const reply = Buffer.concat([Buffer.from(header), Buffer.alloc(${size}, index === 10 ? 10 : index)]);
  for (let at = 0; at < reply.length; at += 40) out(reply.subarray(at, at + 40));
});
process.stdin.on('end', () => process.exit(0));
`;
try {
  const entry = path.join(directory, 'service.mjs');
  await writeFile(entry, service);
  const bundle = path.join(directory, 'bundle.mjs');
  await build({
    stdin: { contents: `export { FrameService } from './frontend/desktop/electron/frame-service';
      export { SessionFrames } from './frontend/desktop/electron/session-frames';`, resolveDir: process.cwd() },
    bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: bundle,
    alias: { '@backend': path.resolve('backend/javascript/packages') }, logLevel: 'error',
  });
  const { FrameService, SessionFrames } = await import(pathToFileURL(bundle).href);
  const controller = new AbortController();
  const { signal } = controller;
  const open = (input = 'video') => FrameService.open(process.execPath, [entry], input, signal);
  const filled = value => new Uint8Array(size).fill(value);

  const client = await open();
  assert.equal(client.video.frameCount, 100);
  const several = await Promise.all([0, 10, 3, 99].map(index => client.frame(index)));
  assert.deepEqual(several, [0, 10, 3, 99].map(filled));
  assert.equal(client.time(3), 0.3);
  assert.equal(client.time(4), undefined);

  const moved = new AbortController();
  const old = client.frame(50, moved.signal);
  const other = client.frame(20);
  moved.abort();
  await assert.rejects(old, { name: 'AbortError' });
  assert.deepEqual(await other, filled(20));
  await assert.rejects(client.frame(70), /broken frame/);
  assert.deepEqual(await client.frame(21), filled(21));
  client.close();
  await client.exited;
  await assert.rejects(client.frame(1), /closed/);
  await assert.rejects(open('bad'), /FRAME_INDEX_UNSUPPORTED/);

  // Frames move from the service to the disk cache, also when the service exits early.
  const file = path.join(directory, 'frames');
  const video = { width: 4, height: 2, fps: 10, duration: 10, frameCount: 100 };
  await writeFile(file, Buffer.concat(Array.from({ length: 100 }, (_, index) => filled(index + 100))));
  const times = Buffer.alloc(800);
  for (let index = 0; index < 100; index++) times.writeDoubleLE(500 + index * 100, index * 8);
  await writeFile(file + '.pts', times);
  const cache = count => ({ file, video: { ...video, frameCount: count } });

  const frames = new SessionFrames();
  const live = await open();
  frames.attach(live);
  assert.equal(frames.video.frameCount, 100);
  frames.publish(cache(5));
  assert.deepEqual(await frames.read(4, signal), filled(104));
  assert.deepEqual(await frames.read(0, signal), filled(100));
  await live.frame(0);
  assert.deepEqual(await frames.read(5, signal), filled(5));
  assert.equal(await frames.time(5, signal), 0.5);
  const overtaken = frames.read(50, signal);
  await delay(20);
  frames.progress(51);
  assert.deepEqual(await overtaken, filled(150));
  const crashed = frames.read(60, signal);
  await live.exited;
  assert.equal(await Promise.race([crashed, delay(50, 'waiting')]), 'waiting');
  frames.progress(61);
  assert.deepEqual(await crashed, filled(160));
  frames.finish(cache(99));
  assert.equal(frames.video.frameCount, 99);
  assert.equal(await frames.time(98, signal), 9.8);
  await assert.rejects(frames.read(99, signal));

  const failed = new SessionFrames();
  failed.publish(cache(5));
  failed.fail(new Error('Decoded video exceeds frame cache limit'));
  const rest = await open();
  failed.attach(rest);
  assert.deepEqual(await failed.read(4, signal), filled(4));
  assert.equal(failed.video.frameCount, 100);
  assert.throws(() => failed.savedCache, /cache limit/);
  const unsaved = new SessionFrames();
  unsaved.publish(cache(5));
  unsaved.attach(await open());
  unsaved.skipSaving();
  assert.equal(unsaved.error, undefined);
  assert.equal(unsaved.saved, 0);
  assert.equal(unsaved.video.frameCount, 100);
  assert.deepEqual(await unsaved.read(4, signal), filled(4));
  controller.abort();
  await rest.exited;
  console.log('Frame service replies, cancellation, disk handover and fallback passed');
} finally {
  await rm(directory, { recursive: true, force: true });
}
