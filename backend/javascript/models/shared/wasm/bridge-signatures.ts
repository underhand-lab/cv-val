const i32 = 0x7f;
const f64 = 0x7c;

const host = {
  asset_size: [i32, i32],
  asset_read: [i32, i32, i32, i32, i32],
  engine_read: [i32, i32, i32],
  engine_is_gpu: [],
  engine_write: [i32, i32, i32],
};

const publicFunctions: [string, number[], boolean][] = [
  ['cv_alloc', [i32], true],
  ['cv_free', [i32, i32], false],
  ['cv_init', [i32, i32], true],
  ['cv_process', [i32, i32, i32, i32, f64], true],
  ['cv_output_ptr', [], true],
  ['cv_output_len', [], true],
  ['cv_dispose', [], false],
];

const u32 = (value: number): number[] => value < 128 ? [value] : [value % 128 + 128, ...u32(value >>> 7)];
const vector = (entries: number[][]) => [...u32(entries.length), ...entries.flat()];
const name = (value: string) => vector(Array.from(new TextEncoder().encode(value), byte => [byte]));
const section = (id: number, bytes: number[]) => [id, ...u32(bytes.length), ...bytes];
const signature = (parameters: readonly number[], returnsValue: boolean) => [
  0x60, ...vector(parameters.map(type => [type])), ...vector(returnsValue ? [[i32]] : []),
];

function abiModule(reset: boolean) {
  const api = reset ? [...publicFunctions, ['cv_reset', [], true] as const] : publicFunctions;
  const names = Object.keys(host);
  return Uint8Array.from([
    0, 97, 115, 109, 1, 0, 0, 0,
    ...section(1, vector([
      ...api.map(([, parameters, result]) => signature(parameters, result)),
      ...Object.values(host).map(parameters => signature(parameters, true)),
    ])),
    ...section(2, vector(api.map(([symbol], index) => [...name('bridge'), ...name(symbol), 0, ...u32(index)]))),
    ...section(3, vector(names.map((_, index) => u32(api.length + index)))),
    ...section(7, vector(names.map((symbol, index) => [...name(symbol), 0, ...u32(api.length + index)]))),
    ...section(10, vector(names.map(() => [4, 0, 0x41, 0x7f, 0x0b]))),
  ]);
}

const probes = new Map<boolean, WebAssembly.Module>();

export async function checkBridgeSignatures(bridge: WebAssembly.Module, engine: WebAssembly.Exports, reset: boolean) {
  let probe = probes.get(reset);
  if (!probe) {
    probe = new WebAssembly.Module(abiModule(reset));
    probes.set(reset, probe);
  }
  const provisional = await WebAssembly.instantiate(probe, {
    bridge: Object.fromEntries([...publicFunctions.map(([symbol]) => symbol), 'cv_reset'].map(symbol => [symbol, () => 0])),
  });
  const instance = await WebAssembly.instantiate(bridge, { cvval: provisional.exports, cvval_engine: engine });
  await WebAssembly.instantiate(probe, { bridge: instance.exports });
}
