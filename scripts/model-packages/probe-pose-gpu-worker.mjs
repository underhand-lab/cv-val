// Serve this module next to the GPU launcher, .task and 600×400 RGB24 fixture.
import createModule from './pose_probe.mjs';

const logs = [];
let engine;
try {
  const read = async path => {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`);
    return new Uint8Array(await response.arrayBuffer());
  };
  const [model, pixels] = await Promise.all([
    read('./pose_landmarker_lite.task'), read('./pose-reference.rgb'),
  ]);
  if (pixels.length !== 600 * 400 * 3) throw new Error('Expected a 600×400 RGB24 fixture');
  const canvas = new OffscreenCanvas(600, 400);
  const started = performance.now();
  engine = await createModule({ canvas, printErr: line => logs.push(line) });
  function withBytes(bytes, use) {
    const pointer = engine._pose_alloc(bytes.length);
    if (!pointer) throw new Error('Engine allocation failed');
    try {
      engine.HEAPU8.set(bytes, pointer);
      return use(pointer);
    } finally {
      engine._pose_free(pointer);
    }
  }
  if (withBytes(model, pointer => engine._pose_init(pointer, model.length)) !== 0) {
    throw new Error('GPU pose initialization failed');
  }
  const initializationMs = performance.now() - started;
  function process(bytes, timestamp) {
    const start = performance.now();
    const status = withBytes(bytes, pointer => engine._pose_process(pointer, bytes.length, 600, 400, timestamp));
    if (status < 0) throw new Error('GPU pose inference failed');
    const offset = engine._pose_output() / Float32Array.BYTES_PER_ELEMENT;
    const values = status === 1 ? null : Array.from(engine.HEAPF32.subarray(offset, offset + 33 * 7));
    if (values?.some(value => !Number.isFinite(value))) throw new Error('Invalid GPU landmarks');
    return { values, elapsedMs: performance.now() - start };
  }
  const first = process(pixels, 0);
  const second = process(pixels, 33);
  if (engine._pose_reset() !== 0) throw new Error('GPU pose reset failed');
  const blank = process(new Uint8Array(pixels.length), 0);
  if (engine._pose_reset() !== 0) throw new Error('GPU pose reset failed');
  const repeated = process(pixels, 0);
  if (!first.values || !second.values || blank.values !== null || !repeated.values) {
    throw new Error('Unexpected GPU detection sequence');
  }
  const resetError = Math.max(...first.values.map((value, index) => Math.abs(value - repeated.values[index])));
  if (resetError > 0.01) throw new Error(`GPU reset changes output: ${resetError}`);
  const gl = canvas.getContext('webgl2');
  const debug = gl?.getExtension('WEBGL_debug_renderer_info');
  const renderer = gl?.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  if (engine._pose_dispose() !== 0) throw new Error('GPU pose disposal failed');
  engine = undefined;
  postMessage({ first, second, initializationMs, resetError, renderer, logs });
} catch (error) {
  engine?._pose_dispose();
  postMessage({ error: String(error), logs });
}
