import type { EngineHost } from '../../../../../backend/javascript/models/shared/wasm/module';

const vertexSource = `#version 300 es
void main() {
  vec2 point = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(point * 2.0 - 1.0, 0.0, 1.0);
}`;

export function webglEngineHost(capability: string): EngineHost | undefined {
  if (!['webgl2-rgba32f-v1', 'webgl2-rgba32f-v2'].includes(capability) || typeof OffscreenCanvas === 'undefined') return;
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
  if (!gl) return;
  const loseContext = gl.getExtension('WEBGL_lose_context');
  if (!gl.getExtension('EXT_color_buffer_float')) {
    loseContext?.loseContext();
    return;
  }
  const context = gl;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const maxSide = Math.min(1024, context.getParameter(context.MAX_TEXTURE_SIZE));
  let memory: WebAssembly.Memory | undefined;

  function range(pointer: number, length: number) {
    const buffer = memory?.buffer;
    if (!buffer || pointer < 0 || length < 0 || pointer > buffer.byteLength - length) {
      throw new Error('Invalid WebGL Wasm memory range');
    }
    return buffer;
  }

  function compile(type: number, source: string) {
    const shader = context.createShader(type);
    if (!shader) throw new Error('Could not create WebGL shader');
    context.shaderSource(shader, source);
    context.compileShader(shader);
    if (!context.getShaderParameter(shader, context.COMPILE_STATUS)) {
      context.deleteShader(shader);
      throw new Error('Could not compile WebGL shader');
    }
    return shader;
  }

  interface Texture { value: WebGLTexture; width: number; height: number }
  const textures = new Map<number, Texture>();
  let textureBytes = 0;
  let nextTexture = 1;
  const framebuffer = context.createFramebuffer();
  if (!framebuffer) {
    loseContext?.loseContext();
    return;
  }
  const target = framebuffer;

  function create(width: number, height: number) {
    const bytes = width * height * 16;
    if (width < 1 || height < 1 || width > maxSide || height > maxSide ||
        textures.size >= 256 || textureBytes + bytes > 128 * 1024 * 1024 || nextTexture > 0x7fffffff) return -1;
    const value = context.createTexture();
    if (!value) return -1;
    context.bindTexture(context.TEXTURE_2D, value);
    context.texStorage2D(context.TEXTURE_2D, 1, context.RGBA32F, width, height);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.NEAREST);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.NEAREST);
    if (context.getError() !== context.NO_ERROR) {
      context.deleteTexture(value);
      return -1;
    }
    const handle = nextTexture++;
    textures.set(handle, { value, width, height });
    textureBytes += bytes;
    return handle;
  }

  function release(handle: number) {
    const texture = textures.get(handle);
    if (!texture) return -1;
    context.deleteTexture(texture.value);
    textures.delete(handle);
    textureBytes -= texture.width * texture.height * 16;
    return 0;
  }

  function pixels(texture: Texture, pointer: number) {
    const values = texture.width * texture.height * 4;
    return new Float32Array(range(pointer, values * 4), pointer, values);
  }

  function upload(handle: number, pointer: number) {
    const texture = textures.get(handle);
    if (!texture || pointer % 4) return -1;
    try {
      context.bindTexture(context.TEXTURE_2D, texture.value);
      context.texSubImage2D(context.TEXTURE_2D, 0, 0, 0, texture.width, texture.height, context.RGBA, context.FLOAT, pixels(texture, pointer));
      return context.getError() === context.NO_ERROR ? 0 : -1;
    } catch { return -1; }
  }

  function attach(texture: Texture) {
    context.bindFramebuffer(context.FRAMEBUFFER, target);
    context.framebufferTexture2D(context.FRAMEBUFFER, context.COLOR_ATTACHMENT0, context.TEXTURE_2D, texture.value, 0);
    return context.checkFramebufferStatus(context.FRAMEBUFFER) === context.FRAMEBUFFER_COMPLETE;
  }

  function download(handle: number, pointer: number) {
    const texture = textures.get(handle);
    if (!texture || pointer % 4) return -1;
    try {
      if (!attach(texture)) return -1;
      context.readPixels(0, 0, texture.width, texture.height, context.RGBA, context.FLOAT, pixels(texture, pointer));
      return context.getError() === context.NO_ERROR ? 0 : -1;
    } catch { return -1; }
  }

  function draw(sourcePtr: number, sourceLen: number, handles: readonly number[], destination: number, legacy = false) {
    const output = textures.get(destination);
    if (!output || handles.includes(destination) || sourceLen < 1 || sourceLen > 16 * 1024) return -1;
    const resources: (() => void)[] = [];
    try {
      const inputs = handles.map(handle => textures.get(handle));
      if (inputs.some(input => !input)) return -1;
      const source = decoder.decode(new Uint8Array(range(sourcePtr, sourceLen), sourcePtr, sourceLen));
      const vertex = compile(context.VERTEX_SHADER, vertexSource);
      resources.push(() => context.deleteShader(vertex));
      const fragment = compile(context.FRAGMENT_SHADER, source);
      resources.push(() => context.deleteShader(fragment));
      const program = context.createProgram();
      if (!program) return -1;
      resources.push(() => context.deleteProgram(program));
      context.attachShader(program, vertex);
      context.attachShader(program, fragment);
      context.linkProgram(program);
      if (!context.getProgramParameter(program, context.LINK_STATUS) || !attach(output)) return -1;
      context.useProgram(program);
      inputs.forEach((input, index) => {
        context.activeTexture(context.TEXTURE0 + index);
        context.bindTexture(context.TEXTURE_2D, input!.value);
        context.uniform1i(context.getUniformLocation(program, legacy ? 'cvval_input' : `cvval_input${index}`), index);
      });
      context.viewport(0, 0, output.width, output.height);
      context.drawArrays(context.TRIANGLES, 0, 3);
      return context.getError() === context.NO_ERROR ? 0 : -1;
    } catch { return -1; }
    finally {
      context.useProgram(null);
      context.activeTexture(context.TEXTURE0);
      for (const dispose of resources.reverse()) dispose();
    }
  }

  function run(sourcePtr: number, sourceLen: number, inputsPtr: number, count: number, destination: number) {
    if (count < 1 || count > 8 || inputsPtr % 4) return -1;
    try {
      const handles = new DataView(range(inputsPtr, count * 4), inputsPtr, count * 4);
      return draw(sourcePtr, sourceLen, Array.from({ length: count }, (_, index) => handles.getInt32(index * 4, true)), destination);
    } catch { return -1; }
  }

  function dispatch(sourcePtr: number, sourceLen: number, inputPtr: number, outputPtr: number, width: number, height: number) {
    const input = create(width, height);
    const output = create(width, height);
    try {
      if (upload(input, inputPtr) || draw(sourcePtr, sourceLen, [input], output, true)) return -1;
      return download(output, outputPtr);
    } finally { release(input); release(output); }
  }

  const imports: WebAssembly.ModuleImports = capability === 'webgl2-rgba32f-v1'
    ? { dispatch }
    : { dispatch, create, upload, run, download, release };
  return {
    imports: capability === 'webgl2-rgba32f-v2'
      ? { cvval_webgl2: imports, env: { emscripten_notify_memory_growth: () => {} } }
      : { cvval_webgl2: imports },
    setMemory(value) { memory = value; },
    dispose() {
      memory = undefined;
      for (const handle of textures.keys()) release(handle);
      context.deleteFramebuffer(target);
      loseContext?.loseContext();
    },
  };
}
