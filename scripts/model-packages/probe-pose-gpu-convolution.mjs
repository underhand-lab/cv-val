// Browser worker fixture. Serve the compiled host, extracted layers, atlas binaries and RGB24 input alongside it.
import {webglEngineHost} from './host.mjs';

try {
  const host = webglEngineHost('webgl2-rgba32f-v2');
  if (!host) throw Error('RGBA32F WebGL host unavailable');
  const [layers, rgb] = await Promise.all([
    fetch('./layers.json').then(response => response.json()),
    fetch('./rgb.bin').then(response => response.arrayBuffer()).then(bytes => new Uint8Array(bytes)),
  ]);
  if (rgb.length !== 600 * 400 * 3) throw Error('Expected 600×400 RGB24');
  function compare(layer, atlas, atlasBytes) {
    const [, inputHeight, inputWidth] = layer.inputs[0].shape;
    const [, outputHeight, outputWidth, channels] = layer.outputs[0].shape;
    if (layer.pad.join() !== '0,0,1,1,1,1,0,0' || layer.stride.join() !== '2,2' || layer.dilation.join() !== '1,1' ||
        layer.padding !== 1 || layer.activation !== 3 || channels !== 24) throw Error('Unexpected convolution options');
    const size = outputHeight * outputWidth * channels;
    const textureWidth = 512;
    const textureHeight = Math.ceil(size / (textureWidth * 4));
    const textureBytes = textureWidth * textureHeight * 16;
    const sourcePtr = 0, padSourcePtr = 4096, handlesPtr = 8192;
    const inputPtr = 16384, outputPtr = inputPtr + textureBytes;
    const constantPtr = outputPtr + textureBytes;
    const weight = atlas.placements[layer.tensor_ids[1]];
    const bias = atlas.placements[layer.tensor_ids[2]];
    if (!weight || !bias || weight.atlas !== bias.atlas) throw Error('Convolution constants must share a texture');
    const atlasTexture = atlas.textures[weight.atlas];
    if (atlasBytes.byteLength !== atlasTexture.width * atlasTexture.height * 16) throw Error('Invalid atlas size');
    const pages = Math.ceil((constantPtr + atlasBytes.byteLength) / 65536);
    const memory = new WebAssembly.Memory({initial:pages, maximum:pages});
    host.setMemory(memory);
    const input = new Float32Array(memory.buffer, inputPtr, textureBytes / 4);
    const padded = new Float32Array(inputHeight * inputWidth * 3);
    const handles = new DataView(memory.buffer, handlesPtr, 8);
    new Uint8Array(memory.buffer, constantPtr, atlasBytes.byteLength).set(new Uint8Array(atlasBytes));
    const output = new Float32Array(memory.buffer, outputPtr, textureBytes / 4);
    for (let y = 1; y < inputHeight - 1; y++) {
      for (let x = 1; x < inputWidth - 1; x++) {
        for (let ch = 0; ch < 3; ch++) {
          const source = 3 * (600 * Math.floor((y - 1) * 400 / (inputHeight - 2)) + Math.floor((x - 1) * 600 / (inputWidth - 2)));
          const value = rgb[source + ch] / 255;
          input[((y - 1) * (inputWidth - 2) + x - 1) * 3 + ch] = value;
          padded[(y * inputWidth + x) * 3 + ch] = value;
        }
      }
    }
    const padShader = new TextEncoder().encode(`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D cvval_input0;
out vec4 result;
float pad(int i) {
  int n = i / 3;
  int x = n % ${inputWidth};
  int y = n / ${inputWidth};
  if (x < 1 || x >= ${inputWidth - 1} || y < 1 || y >= ${inputHeight - 1}) return 0.0;
  int source = (((y - 1) * ${inputWidth - 2}) + x - 1) * 3 + i % 3;
  int texel = source / 4;
  return texelFetch(cvval_input0, ivec2(texel % ${textureWidth}, texel / ${textureWidth}), 0)[source % 4];
}
void main() {
  int i = (int(gl_FragCoord.y) * ${textureWidth} + int(gl_FragCoord.x)) * 4;
  result = vec4(pad(i), pad(i+1), pad(i+2), pad(i+3));
}`);
    const shader = new TextEncoder().encode(`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D cvval_input0;
uniform highp sampler2D cvval_input1;
out vec4 result;
float scalar(int index) {
  int texel = index / 4;
  return texelFetch(cvval_input0, ivec2(texel % ${textureWidth}, texel / ${textureWidth}), 0)[index % 4];
}
float coefficient(int index) {
  int texel = index / 4;
  return texelFetch(cvval_input1, ivec2(texel % ${atlasTexture.width}, texel / ${atlasTexture.width}), 0)[index % 4];
}
float convolve(int index) {
  if (index >= ${size}) return 0.0;
  int channel = index % ${channels};
  int x = (index / ${channels}) % ${outputWidth};
  int y = index / (${channels} * ${outputWidth});
  float sum = coefficient(${bias.offset_values} + channel);
  for (int dy = 0; dy < 3; dy++) {
    for (int dx = 0; dx < 3; dx++) {
      for (int ch = 0; ch < 3; ch++) {
        sum += scalar(((2 * y + dy) * ${inputWidth} + 2 * x + dx) * 3 + ch)
             * coefficient(${weight.offset_values} + channel * 27 + (dy * 3 + dx) * 3 + ch);
      }
    }
  }
  return clamp(sum, 0.0, 6.0);
}
void main() {
  int offset = (int(gl_FragCoord.y) * ${textureWidth} + int(gl_FragCoord.x)) * 4;
  result = vec4(convolve(offset), convolve(offset + 1), convolve(offset + 2), convolve(offset + 3));
}`);
    new Uint8Array(memory.buffer).set(shader, sourcePtr);
    new Uint8Array(memory.buffer).set(padShader, padSourcePtr);
    const gpu = host.imports.cvval_webgl2;
    const start = performance.now();
    const inputHandle = gpu.create(textureWidth, textureHeight);
    const paddedHandle = gpu.create(textureWidth, textureHeight);
    const constantsHandle = gpu.create(atlasTexture.width, atlasTexture.height);
    const outputHandle = gpu.create(textureWidth, textureHeight);
    let status;
    try {
      handles.setInt32(0, inputHandle, true);
      status = gpu.upload(inputHandle, inputPtr) || gpu.upload(constantsHandle, constantPtr) ||
        gpu.run(padSourcePtr, padShader.length, handlesPtr, 1, paddedHandle);
      if (!status) {
        handles.setInt32(0, paddedHandle, true);
        handles.setInt32(4, constantsHandle, true);
        status = gpu.run(sourcePtr, shader.length, handlesPtr, 2, outputHandle) || gpu.download(outputHandle, outputPtr);
      }
    } finally {
      [inputHandle,paddedHandle,constantsHandle,outputHandle].forEach(gpu.release);
    }
    const dispatchMs = performance.now() - start;
    if (status !== 0) throw Error('Convolution dispatch failed');
    let maxError = 0;
    for (let y = 0; y < outputHeight; y++) {
      for (let x = 0; x < outputWidth; x++) {
        for (let ch = 0; ch < channels; ch++) {
          let sum = layer.bias[ch];
          for (let dy = 0; dy < 3; dy++) {
            for (let dx = 0; dx < 3; dx++) {
              for (let c = 0; c < 3; c++) {
                sum += padded[((2 * y + dy) * inputWidth + 2 * x + dx) * 3 + c] * layer.weights[ch * 27 + (dy * 3 + dx) * 3 + c];
              }
            }
          }
          const difference = Math.abs(Math.max(0, Math.min(6, sum)) - output[(y * outputWidth + x) * channels + ch]);
          maxError = Math.max(maxError, difference);
        }
      }
    }
    if (!(maxError <= 0.0001)) throw Error(`Convolution error ${maxError}`);
    return {size, maxError, dispatchMs, atlasBytes: atlasBytes.byteLength};
  }
  try {
    const results = [];
    for (const [name, [graph]] of Object.entries(layers)) {
      const atlas = graph.texture_schedule.constant_atlas;
      const placement = atlas.placements[graph.first_convolution.tensor_ids[1]];
      const response = await fetch(`./${name.replace(/\.tflite$/, '')}-0-${placement.atlas}.rgba32f`);
      if (!response.ok) throw Error(`Could not load atlas for ${name}`);
      results.push([name, compare(graph.first_convolution, atlas, await response.arrayBuffer())]);
    }
    postMessage({ layers: Object.fromEntries(results) });
  }
  finally { host.dispose(); }
} catch (error) { postMessage({error:String(error)}); }
