import { workerHandler } from '../../../../../backend/javascript/models/shared/wasm/worker-protocol';
import type { Request, Response } from '../../../../../backend/javascript/models/shared/wasm/worker-protocol';
import { webglEngineHost } from './webgl-engine-host';

const scope = globalThis as unknown as {
  postMessage(response: Response): void;
  onmessage: ((event: MessageEvent<Request>) => void) | null;
};
const handle = workerHandler(response => scope.postMessage(response), webglEngineHost);
scope.onmessage = event => { void handle(event.data); };
