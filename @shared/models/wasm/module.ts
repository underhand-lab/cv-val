const PAGE_LIMIT = 8192; // 512 MiB
export const OUTPUT_LIMIT = 16 * 1024 * 1024;

const exports = ['cv_alloc', 'cv_free', 'cv_init', 'cv_process', 'cv_output_ptr', 'cv_output_len', 'cv_dispose'];
const imports = new Set(['asset_size', 'asset_read']);

// Inspect section metadata after the engine has validated the binary encoding.
function inspectMemory(bytes: Uint8Array) {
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
  let memory = false;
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
      memory = true;
    }
    offset = end;
  }
  if (!memory) throw new Error('Wasm memory is required');
}

export async function compileBackend(bytes: Uint8Array<ArrayBuffer>) {
  const module = await WebAssembly.compile(bytes);
  inspectMemory(bytes);
  for (const entry of WebAssembly.Module.imports(module)) {
    if (entry.module !== 'cvval' || entry.kind !== 'function' || !imports.has(entry.name)) {
      throw new Error(`Unsupported Wasm import: ${entry.module}.${entry.name}`);
    }
  }
  const names = new Map(WebAssembly.Module.exports(module).map(entry => [entry.name, entry.kind]));
  if (names.get('memory') !== 'memory' || exports.some(name => names.get(name) !== 'function')) {
    throw new Error('Missing required Wasm exports');
  }
  return module;
}
