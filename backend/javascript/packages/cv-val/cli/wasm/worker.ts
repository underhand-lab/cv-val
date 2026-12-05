import { nativeGpuHost } from './native-gpu-host';
import { parentPort } from 'node:worker_threads';
import { workerHandler } from '../../../../models/shared/wasm/worker-protocol';

if (!parentPort) throw new Error('Expected a Wasm worker thread');
const port = parentPort;
port.on('message', workerHandler(response => port.postMessage(response), nativeGpuHost));
