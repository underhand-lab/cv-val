import { cpuEngineHost } from './cpu-engine-host';
import { checkBridgeSignatures } from './bridge-signatures';

const PAGE_LIMIT = 8192; // 512 MiB
export const OUTPUT_LIMIT = 16 * 1024 * 1024;

const exports = ['cv_alloc', 'cv_free', 'cv_init', 'cv_process', 'cv_output_ptr', 'cv_output_len', 'cv_dispose'];
const imports = new Set(['asset_size', 'asset_read']);

// Inspect section metadata after the engine has validated the binary encoding.
export function inspectMemory(bytes: Uint8Array) {
  let offset = 8;
  function readU32(end: number) {
    let value = 0;
    for (let shift = 0; shift < 35 && offset < end; shift += 7) {
      const byte = bytes[offset++];
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
    throw new Error('Invalid Wasm section metadata');
  }
  let pages: number | undefined;
  while (offset < bytes.length) {
    const section = bytes[offset++];
    const size = readU32(bytes.length);
    const end = offset + size;
    if (section === 8) throw new Error('Wasm start functions are not allowed');
    if (section === 5) {
      if (readU32(end) !== 1 || readU32(end) !== 1) {
        throw new Error('Wasm must define one non-shared 32-bit memory with a maximum');
      }
      const initial = readU32(end);
      const max = readU32(end);
      if (initial > max || max > PAGE_LIMIT) throw new Error('Wasm memory exceeds limit');
      pages = max;
    }
    offset = end;
  }
  if (pages === undefined) throw new Error('Wasm memory is required');
  return pages;
}

export async function compileBackend(bytes: Uint8Array<ArrayBuffer>, reuse?: 'stateless' | 'reset', engineFunctions: readonly string[] = []) {
  const module = await WebAssembly.compile(bytes);
  inspectMemory(bytes);
  for (const entry of WebAssembly.Module.imports(module)) {
    const allowed = entry.kind === 'function' && (
      (entry.module === 'cvval' && (imports.has(entry.name) ||
        (engineFunctions.length > 0 && (entry.name === 'engine_read' || entry.name === 'engine_write' || entry.name === 'engine_is_gpu')))) ||
      (entry.module === 'cvval_engine' && engineFunctions.includes(entry.name))
    );
    if (!allowed) {
      throw new Error(`Unsupported Wasm import: ${entry.module}.${entry.name}`);
    }
  }
  const names = new Map(WebAssembly.Module.exports(module).map(entry => [entry.name, entry.kind]));
  if (names.get('memory') !== 'memory' || exports.some(name => names.get(name) !== 'function')) {
    throw new Error('Missing required Wasm exports');
  }
  if (reuse === 'reset' && names.get('cv_reset') !== 'function') {
    throw new Error('Wasm backend declares reset reuse but does not export cv_reset');
  }
  return module;
}

export async function validateEngineLink(
  bridgeBytes: Uint8Array<ArrayBuffer>,
  engineBytes: Uint8Array<ArrayBuffer>,
  functions: readonly string[],
  reuse?: 'stateless' | 'reset',
  compiledEngine?: WebAssembly.Module | Promise<WebAssembly.Module>,
) {
  const [bridge, engine] = await Promise.all([
    compileBackend(bridgeBytes, reuse, functions),
    compiledEngine ?? WebAssembly.compile(engineBytes),
  ]);
  checkCombinedMemory(bridgeBytes, engineBytes);
  const { bindings, memory } = await instantiateEngine(engine, functions, false);
  await validateEngineBindings(bridge, functions, bindings, memory, reuse);
  return { bridge, engine };
}

export async function validateGpuEngineLink(
  bridge: WebAssembly.Module, bridgeBytes: Uint8Array, engineBytes: Uint8Array<ArrayBuffer>,
  functions: readonly string[], reuse?: 'stateless' | 'reset',
) {
  const engine = await WebAssembly.compile(engineBytes);
  checkCombinedMemory(bridgeBytes, engineBytes);
  const imports: WebAssembly.Imports = Object.create(null);
  for (const { module, name, kind } of WebAssembly.Module.imports(engine)) {
    if (kind !== 'function') throw new Error(`Unsupported GPU Wasm engine import kind: ${kind}`);
    (imports[module] ??= Object.create(null))[name] = () => { throw new Error('GPU host unavailable during validation'); };
  }
  const instance = await WebAssembly.instantiate(engine, imports);
  const memory = instance.exports.memory;
  await validateEngineBindings(bridge, functions, engineBindings(instance, functions),
    memory instanceof WebAssembly.Memory ? memory : undefined, reuse);
  return engine;
}

function checkCombinedMemory(bridge: Uint8Array, engine: Uint8Array) {
  if (inspectMemory(bridge) + inspectMemory(engine) > PAGE_LIMIT) throw new Error('Combined Wasm memory exceeds limit');
}

async function validateEngineBindings(
  bridge: WebAssembly.Module, functions: readonly string[], bindings: WebAssembly.Exports,
  memory: WebAssembly.Memory | undefined, reuse?: 'stateless' | 'reset',
) {
  const bridgeImports = new Set(WebAssembly.Module.imports(bridge)
    .filter(entry => entry.module === 'cvval_engine').map(entry => entry.name));
  if (functions.some(name => !bridgeImports.has(name))) throw new Error('Declared Wasm engine function is not imported');
  if (!memory && WebAssembly.Module.imports(bridge).some(entry =>
    entry.module === 'cvval' && (entry.name === 'engine_read' || entry.name === 'engine_write' || entry.name === 'engine_is_gpu'))) {
    throw new Error('Wasm engine memory export is required for transfers');
  }
  await checkBridgeSignatures(bridge, bindings, reuse === 'reset');
}

export interface EngineHost {
  imports: WebAssembly.Imports;
  setMemory(memory: WebAssembly.Memory | undefined): void;
  dispose?(): void;
}

export async function instantiateEngine(
  engine: WebAssembly.Module, functions: readonly string[], initialize = true, host: EngineHost = cpuEngineHost(),
) {
  const imports: WebAssembly.Imports = host.imports;
  for (const { module, name, kind } of WebAssembly.Module.imports(engine)) {
    if (kind !== 'function' || !Object.hasOwn(imports, module) || !Object.hasOwn(imports[module], name)) {
      throw new Error(`Unsupported Wasm engine import: ${module}.${name}`);
    }
  }
  const engineInstance = await WebAssembly.instantiate(engine, imports);
  const memory = engineInstance.exports.memory;
  const start = engineInstance.exports._initialize;
  host.setMemory(memory instanceof WebAssembly.Memory ? memory : undefined);
  if (start !== undefined) {
    if (!(memory instanceof WebAssembly.Memory) || typeof start !== 'function') throw new Error('Invalid CPU engine initializer');
    if (initialize) start();
  }
  return { bindings: engineBindings(engineInstance, functions), memory: memory instanceof WebAssembly.Memory ? memory : undefined };
}

function engineBindings(instance: WebAssembly.Instance, functions: readonly string[]) {
  const bindings: Record<string, WebAssembly.ExportValue> = Object.create(null);
  for (const name of functions) {
    const binding = instance.exports[name];
    if (typeof binding !== 'function') throw new Error(`Missing Wasm engine function: ${name}`);
    bindings[name] = binding;
  }
  return bindings;
}
