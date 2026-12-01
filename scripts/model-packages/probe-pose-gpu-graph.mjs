// Chrome worker fixture for executing the extracted TFLite tensor graphs.
import { createPoseGraphTracker } from './pose-graph-tracker.mjs';
import { webglEngineHost } from './host.mjs';
import { createGraphShader, textureShape } from './pose-graph-shaders.mjs';
import { detectPoseRoi } from './pose-detector-roi.mjs';
import { projectRoi } from './pose-graph-geometry.mjs';

async function get(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not load ${path}`);
  return response;
}

async function execute(host, name, graph, rgb, inputTensor) {
  const api = host.imports.cvval_webgl2;
  const { constant_atlas: atlas, steps } = graph.texture_schedule;
  const maxTextureBytes = 1024 * 1024 * 16;
  const dataPtr = 65536;
  const pages = (dataPtr + maxTextureBytes) / 65536;
  const memory = new WebAssembly.Memory({ initial: pages, maximum: pages });
  host.setMemory(memory);
  const scratch = new Uint8Array(memory.buffer, dataPtr);
  const values = new Float32Array(memory.buffer, dataPtr);
  const handles = new DataView(memory.buffer, 16384, 8 * 4);
  const encoder = new TextEncoder();
  const tensors = new Map();
  const allocated = new Set();
  const constants = [];
  function create({ width, height }) {
    const handle = api.create(width, height);
    if (handle < 0) throw new Error(`Texture allocation failed: ${width}×${height}`);
    allocated.add(handle);
    return handle;
  }
  function release(handle) {
    if (api.release(handle) !== 0) throw new Error('Texture release failed');
    allocated.delete(handle);
  }
  const started = performance.now();
  try {
    for (const [index, dimension] of atlas.textures.entries()) {
      const bytes = await (await get(`./${name.replace(/\.tflite$/, '')}-0-${index}.rgba32f`)).arrayBuffer();
      if (bytes.byteLength !== dimension.width * dimension.height * 16) throw new Error('Invalid constant texture');
      scratch.set(new Uint8Array(bytes));
      const handle = create(dimension);
      if (api.upload(handle, dataPtr) !== 0) throw new Error('Constant upload failed');
      constants.push(handle);
    }
    const [inputId] = graph.graph_inputs;
    const shape = graph.tensors[inputId].shape;
    const [, height, width] = shape;
    const dimension = textureShape(shape);
    values.fill(0, 0, dimension.width * dimension.height * 4);
    if (inputTensor) values.set(inputTensor);
    else for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) {
        const source = (Math.floor(row * 400 / height) * 600 + Math.floor(column * 600 / width)) * 3;
        const destination = (row * width + column) * 3;
        for (let channel = 0; channel < 3; channel++) values[destination + channel] = rgb[source + channel] / 255;
      }
    }
    const input = create(dimension);
    if (api.upload(input, dataPtr) !== 0) throw new Error('Input upload failed');
    tensors.set(inputId, input);
    for (const [index, step] of steps.entries()) {
      const { inputs, source } = createGraphShader(graph, step);
      const encoded = encoder.encode(source);
      new Uint8Array(memory.buffer, 0, encoded.length).set(encoded);
      inputs.forEach((id, slot) => {
        const placement = atlas.placements[id];
        const handle = placement ? constants[placement.atlas] : tensors.get(id);
        if (!handle) throw new Error(`Missing tensor ${id}`);
        handles.setInt32(slot * 4, handle, true);
      });
      const [id] = step.outputs;
      const output = create(textureShape(graph.tensors[id].shape));
      tensors.set(id, output);
      if (api.run(0, encoded.length, 16384, inputs.length, output) !== 0) {
        throw new Error(`${name}: GPU operation ${index} (${step.name}) failed`);
      }
      for (const released of step.release) {
        release(tensors.get(released));
        tensors.delete(released);
      }
    }
    const outputs = [];
    const detectorTensors = new Map();
    for (const id of graph.graph_outputs) {
      if (api.download(tensors.get(id), dataPtr) !== 0) throw new Error(`Output download failed: ${id}`);
      const length = graph.tensors[id].shape.reduce((product, value) => product * value, 1);
      const output = values.subarray(0, length);
      if (inputTensor) {
        outputs.push(output.slice());
        continue;
      }
      const response = await get(`./${name.replace(/\.tflite$/, '')}-${id}.f32`);
      const reference = new DataView(await response.arrayBuffer());
      if (reference.byteLength !== length * 4) throw new Error(`CPU tensor size mismatch: ${id}`);
      let nonzero = 0;
      let maxError = 0;
      let squaredError = 0;
      let outsideTolerance = 0;
      const detectorTensor = name === 'pose_detector.tflite' ? { gpu: output.slice(), cpu: new Float32Array(length) } : undefined;
      for (const [index, value] of output.entries()) {
        const cpu = reference.getFloat32(index * 4, true);
        if (detectorTensor) detectorTensor.cpu[index] = cpu;
        if (!Number.isFinite(value) || !Number.isFinite(cpu)) throw new Error(`Nonfinite output: ${id}`);
        const error = Math.abs(value - cpu);
        maxError = Math.max(error, maxError);
        squaredError += error * error;
        if (error > 0.001 + Math.abs(cpu) * 0.0001) outsideTolerance++;
        if (value !== 0) nonzero++;
      }
      outputs.push({ id, length, nonzero, maxError, rmsError: Math.sqrt(squaredError / length), outsideTolerance });
      if (detectorTensor) detectorTensors.set(length, detectorTensor);
    }
    if (inputTensor) return outputs;
    let roi;
    if (detectorTensors.size) {
      const boxes = detectorTensors.get(2254 * 12);
      const logits = detectorTensors.get(2254);
      const project = (x, y) => [x * 600, y * 400]; // The probe stretches RGB to a square.
      roi = { gpu: detectPoseRoi(boxes.gpu, logits.gpu, project), cpu: detectPoseRoi(boxes.cpu, logits.cpu, project) };
    }
    return { outputs, roi, operations: steps.length, elapsedMs: performance.now() - started };
  } finally {
    for (const handle of allocated) release(handle);
  }
}

async function openWasmGraphs(host, names, models) {
  const binary = await (await get('./engine-probe.wasm')).arrayBuffer();
  const { instance } = await WebAssembly.instantiate(binary, host.imports);
  const api = instance.exports;
  host.setMemory(api.memory);
  const pointer = api.graph_scratch();
  try {
    for (const [index, name] of names.entries()) {
      const [graph] = models[name];
      const { textures } = graph.texture_schedule.constant_atlas;
      for (const [slot, { width, height }] of textures.entries()) {
        const bytes = await (await get(`./${name.replace(/\.tflite$/, '')}-0-${slot}.rgba32f`)).arrayBuffer();
        if (bytes.byteLength !== width * height * 16) throw new Error(`Invalid Wasm atlas size: ${name}`);
        new Uint8Array(api.memory.buffer, pointer, bytes.byteLength).set(new Uint8Array(bytes));
        if (api.graph_init(index, slot, bytes.byteLength) !== 0) throw new Error(`Wasm atlas init failed: ${name}`);
      }
    }
    return {
      run(index, graph, input) {
        const { width, height } = textureShape(graph.tensors[graph.graph_inputs[0]].shape);
        const scratch = new Float32Array(api.memory.buffer, pointer, width * height * 4);
        scratch.set(input);
        scratch.fill(0, input.length);
        if (api.graph_run(index) !== 0) throw new Error(`Wasm graph failed: ${names[index]}`);
        return graph.graph_outputs.map((id, slot) => {
          const length = api.graph_read(index, slot);
          const expected = graph.tensors[id].shape.reduce((product, value) => product * value, 1);
          if (length !== expected) throw new Error(`Wasm graph output size mismatch: ${id}`);
          return new Float32Array(api.memory.buffer, pointer, length).slice();
        });
      },
      dispose: () => api.graph_dispose(),
    };
  } catch (error) {
    api.graph_dispose();
    throw error;
  }
}

try {
  const host = webglEngineHost('webgl2-rgba32f-v2');
  if (!host) throw new Error('WebGL float textures unavailable');
  let wasm;
  try {
    const rgb = new Uint8Array(await (await get('./rgb.bin')).arrayBuffer());
    if (rgb.length !== 600 * 400 * 3) throw new Error('Expected 600×400 RGB24');
    const models = await (await get('./layers.json')).json();
    const options = new URL(self.location.href).searchParams;
    if (options.has('pipeline')) {
      const detector = 'pose_detector.tflite';
      const landmark = 'pose_landmarks_detector.tflite';
      if (options.has('wasm')) wasm = await openWasmGraphs(host, [detector, landmark], models);
      const run = (index, name, input) => wasm
        ? wasm.run(index, models[name][0], input)
        : execute(host, name, models[name][0], rgb, input);
      let detectionRuns = 0;
      const tracker = createPoseGraphTracker(
        input => {
          detectionRuns++;
          return run(0, detector, input);
        },
        input => run(1, landmark, input),
      );
      const process = pixels => tracker.process(pixels, 600, 400);
      const result = await process(rgb);
      if (!result) throw new Error('No pose detected in the pose reference frame');
      const { roi, pose } = result;
      const [, cpu] = await (await get('./cpu-pose.json')).json();
      const maxError = Object.fromEntries(['points', 'world', 'scores'].map(key => [
        key, Math.max(...pose[key].flat().map((value, index) => Math.abs(value - cpu[key].flat()[index]))),
      ]));
      const sequence = [];
      if (options.has('sequence')) {
        sequence.push({ joints: pose.points.length, detectionRuns });
        const blank = new Uint8Array(rgb.length);
        for (const pixels of [rgb, blank, blank, rgb]) {
          const frame = await process(pixels);
          sequence.push({ joints: frame?.pose.points.length ?? 0, detectionRuns });
        }
        tracker.reset();
        const restarted = await process(rgb);
        sequence.push({
          joints: restarted?.pose.points.length ?? 0,
          detectionRuns,
          matchesFirst: JSON.stringify(restarted) === JSON.stringify(result),
        });
      }
      postMessage({ roi, joints: pose.points.length, maxError, pose, sequence, execution: wasm ? 'wasm' : 'js' });
    } else {
      const results = {};
      for (const [name, [graph]] of Object.entries(models)) results[name] = await execute(host, name, graph, rgb);
      postMessage({ results });
    }
  } finally {
    try { wasm?.dispose(); } finally { host.dispose(); }
  }
} catch (error) { postMessage({ error: String(error) }); }
