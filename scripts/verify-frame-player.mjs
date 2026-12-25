import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({
  entryPoints: ['frontend/shared/apps/workspace/playback/frame-player.ts'], bundle: true, format: 'esm', write: false,
});
const { FramePlayer } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const settle = () => new Promise(resolve => setImmediate(resolve));

/** Plays on a simulated 60 Hz display. Each load takes `latency` refreshes. */
async function play({ count = 60, rate = 60, latency = 0, refreshes = 60, index = 0, broken = [], ...events }) {
  const state = { shown: [], leases: 0, most: 0, ended: false, count, growing: false, refresh: 0 };
  const pending = [];
  const player = new FramePlayer({
    index, rate, frameCount: () => state.count, growing: () => state.growing,
    acquire: (frame, signal) => new Promise((resolve, reject) => {
      pending.push({ at: state.refresh + latency, run() {
        if (signal.aborted || broken.includes(frame)) { reject(new Error('unavailable')); return; }
        state.most = Math.max(state.most, ++state.leases);
        let released = false;
        resolve({ release() { assert(!released, 'released twice'); released = true; state.leases--; } });
      } });
    }),
    show: frame => { state.shown.push(frame); }, ended: () => { state.ended = true; },
  });
  events.start?.(state, player);
  for (; state.refresh < refreshes && !state.ended; state.refresh++) {
    events[state.refresh]?.(state, player);
    player.tick(state.refresh * 1000 / 60 + (state.refresh % 2 ? 3 : 0));
    for (let at = 0; at < pending.length;) pending[at].at <= state.refresh ? pending.splice(at, 1)[0].run() : at++;
    await settle();
  }
  player.stop();
  for (const { run } of pending) run();
  await settle();
  assert.equal(state.leases, 0, 'every frame is released');
  assert(state.most <= 6);
  return state;
}
const range = (from, to, step = 1) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

const smooth = await play({ refreshes: 200 });
assert.deepEqual(smooth.shown, range(1, 59));
assert(smooth.ended);
assert.deepEqual((await play({ latency: 2, refreshes: 200 })).shown, range(1, 59));
assert.deepEqual((await play({ rate: 120, refreshes: 200 })).shown.slice(0, 20), range(2, 40, 2));
assert.deepEqual((await play({ broken: [5, 6], refreshes: 200 })).shown, range(1, 59));

// Loads slower than the display skip frames but keep moving at about the right speed.
const slow = await play({ count: 1000, latency: 12, refreshes: 300 });
assert(slow.shown.length > 60, `shown ${slow.shown.length}`);
assert(slow.shown.every((frame, i) => !i || frame > slow.shown[i - 1]));
assert(slow.shown.at(-1) > 250, `reached ${slow.shown.at(-1)}`);

const growing = await play({ count: 10, refreshes: 80, start: state => { state.growing = true; },
  40: state => { state.count = 20; }, 60: state => { state.growing = false; } });
assert.deepEqual(growing.shown, range(1, 19));
assert(growing.ended);

const moved = await play({ count: 200, refreshes: 40, 20: (state, player) => {
  player.moved(state.shown.at(-2));
  player.moved(100);
} });
assert.equal(moved.shown.find(frame => frame > 50), 101);
console.log('Playback order, speed, slow loads, growing videos and seeking passed');
