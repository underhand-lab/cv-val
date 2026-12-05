import assert from 'node:assert/strict';
import { createPresentationOrder } from '../frontend/shared/apps/browser-analysis/presentation-order.ts';

const order = createPresentationOrder([0, 90, 30, 60, 90, 150]);
const push = (timestampUs, label = String(timestampUs)) => order.push({ timestampUs, label });
const ready = () => [...order.ready()].map(frame => frame.label);

push(0);
assert.deepEqual(ready(), ['0']);
push(90, '90a');
assert.deepEqual(ready(), []);
push(30);
assert.deepEqual(ready(), ['30']);
push(90, '90b');
push(60);
assert.deepEqual(ready(), ['60', '90a', '90b']);
push(180);
assert.deepEqual(ready(), []);
assert.deepEqual([...order.finish()].map(frame => frame.label), ['180']);

const missing = createPresentationOrder([10, 30, 50]);
missing.push({ timestampUs: 40 });
missing.push({ timestampUs: 10 });
missing.push({ timestampUs: 50 });
assert.deepEqual([...missing.ready()], []);
assert.deepEqual([...missing.finish()].map(frame => frame.timestampUs), [10, 40, 50]);

const cancelled = createPresentationOrder([0, 30]);
cancelled.push({ timestampUs: 30 });
const disposed = [];
cancelled.close(frame => disposed.push(frame.timestampUs));
assert.deepEqual(disposed, [30]);
assert.deepEqual([...cancelled.finish()], []);
console.log('Presentation order, gaps, duplicate timestamps and cancellation passed');
