import assert from 'node:assert/strict';
import { errorMessage } from '../frontend/shared/shared/utils/error-message.ts';

const target = Object.assign(new EventTarget(), { src: '/external/models/runtime.js' });
const event = new Event('error');
target.dispatchEvent(event);
assert.equal(errorMessage(event, 'Could not load model'),
    'Could not load model (error · /external/models/runtime.js)');

const request = Object.assign(new EventTarget(), { responseURL: '/model.wasm', status: 404 });
const failure = Object.assign(new Event('error'), { message: 'Asset failed' });
request.dispatchEvent(failure);
assert.equal(errorMessage(failure, 'Could not initialize model'),
    'Could not initialize model (error · HTTP 404 · /model.wasm · Asset failed)');

assert.equal(errorMessage(new Event('error')), 'Operation failed (error)');
assert.equal(errorMessage(new Error('Processing cancelled')), 'Processing cancelled');
assert.equal(errorMessage('Missing file'), 'Missing file');
console.log('Browser Event errors preserve the operation, resource and available diagnostics');
