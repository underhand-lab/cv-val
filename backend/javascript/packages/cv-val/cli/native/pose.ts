import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { MEDIAPIPE_LANDMARK_NAMES } from '../../../../models/shared/pose-landmarks';
import type { WasmFrame } from '../../../../models/shared/wasm/instance';

function landmarks<T>(values: T[]) {
  return Object.fromEntries(values.map((value, index) => [MEDIAPIPE_LANDMARK_NAMES[index], value]));
}

export async function createPose(entrypoint: string, width: number, height: number, signal?: AbortSignal) {
  const executable = process.platform === 'win32' ? 'cv-val-pose.exe' : 'cv-val-pose';
  const worker = fileURLToPath(new URL(`./pose-helper/${executable}`, import.meta.url));
  const child = spawn(worker, [entrypoint, String(width), String(height)], { signal, windowsHide: true });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let stderr = '';
  let failure: Error | undefined;
  child.stderr.on('data', chunk => { stderr = (stderr + String(chunk)).slice(-2048); });
  child.on('error', error => { failure = error; });
  child.stdin.on('error', error => { failure = error; });
  const closed = new Promise(resolve => child.once('close', resolve));
  async function next() {
    const line = await lines.next();
    signal?.throwIfAborted();
    if (line.done) {
      await closed;
      throw new Error(`MediaPipe worker failed. Check that the bundled pose-helper directory matches this OS and architecture. ${failure?.message ?? stderr.trim()}`);
    }
    return JSON.parse(line.value);
  }
  async function dispose() {
    child.stdin.end();
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
  }
  try {
    await next();
  } catch (error) {
    await dispose();
    throw error;
  }
  return {
    async process({ pixels, timestampMs }: WasmFrame) {
      child.stdin.write(`${timestampMs}\n`);
      await new Promise<void>((resolve, reject) => child.stdin.write(pixels, error => error ? reject(error) : resolve()));
      const result = await next();
      if (!result) return null;
      return { landmarks3d: landmarks(result.world), landmarks2dList: [landmarks(result.points)],
        visibilityScoreList: [landmarks(result.scores)] };
    },
    async reset() {
      child.stdin.write("reset\n");
      await next();
    },
    dispose,
  };
}
