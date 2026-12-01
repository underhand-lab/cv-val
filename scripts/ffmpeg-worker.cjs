const { openSync, closeSync, fstatSync, readSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { parentPort, workerData } = require('node:worker_threads');

const byteLimit = 64 * 1024 * 1024;
const { input, args, method, frameSize, acknowledgement } = workerData;

async function run() {
  globalThis.self = { location: { href: pathToFileURL(__filename).href } };
  const createCore = require('./ffmpeg-core.cjs');
  const core = await createCore({ wasmBinary: readFileSync(join(__dirname, 'ffmpeg-core.wasm')) });
  const { FS } = core;
  const fd = openSync(input, 'r');
  let diagnostic = '';
  let outputFailure;
  const json = [];
  let metadataLength = 0;
  let offset = 0;
  let frames = 0;
  let pixels = frameSize ? new Uint8Array(frameSize) : undefined;
  try {
    const info = fstatSync(fd);
    if (!info.isFile()) throw new Error('Video input must be a regular file');
    FS.create('/input');
    const source = FS.lookupPath('/input').node;
    source.usedBytes = info.size;
    source.stream_ops = { ...source.stream_ops, read(_stream, buffer, start, length, position) {
      return readSync(fd, buffer, start, length, position);
    } };
    FS.create('/output');
    const target = FS.lookupPath('/output').node;
    target.stream_ops = { ...target.stream_ops, write(_stream, buffer, start, length) {
      try {
        const bytes = buffer.subarray(start, start + length);
        if (pixels) {
          let cursor = 0;
          while (cursor < bytes.length) {
            const count = Math.min(pixels.length - offset, bytes.length - cursor);
            pixels.set(bytes.subarray(cursor, cursor + count), offset);
            cursor += count;
            offset += count;
            if (offset !== pixels.length) continue;
            const ticket = Atomics.load(acknowledgement, 0);
            parentPort.postMessage({ pixels }, [pixels.buffer]);
            Atomics.wait(acknowledgement, 0, ticket);
            pixels = new Uint8Array(frameSize);
            offset = 0;
            frames++;
          }
        } else {
          metadataLength += length;
          if (metadataLength > byteLimit) throw new Error('Video metadata exceeds limit');
          json.push(Buffer.from(bytes));
        }
        return length;
      } catch (error) {
        outputFailure = error;
        throw error;
      }
    } };
    core.setLogger(({ type, message }) => {
      if (type === 'stderr') diagnostic = (diagnostic + message + '\n').slice(-4096);
    });
    const code = core[method](...args);
    if (outputFailure) throw outputFailure;
    // ffprobe can leave the return slot at -1 after writing complete JSON.
    if (code !== 0 && !(method === 'ffprobe' && code === -1 && !diagnostic)) {
      throw new Error(diagnostic.trim() || `FFmpeg Wasm returned ${code}`);
    }
    if (frameSize && (offset || !frames)) throw new Error('Missing or incomplete RGB frame');
    parentPort.postMessage({ done: true, probe: frameSize ? undefined : JSON.parse(Buffer.concat(json).toString('utf8')) });
  } finally {
    closeSync(fd);
  }
}

run().catch(error => parentPort.postMessage({ error: error.message }));
