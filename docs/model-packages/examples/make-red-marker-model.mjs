import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const output = process.argv[2];
if (!output) throw new Error('Usage: node make-red-marker-model.mjs <package-directory>');

const schema = new TextEncoder();
const unsigned = n => n < 128 ? [n] : [128 | n % 128, ...unsigned(Math.floor(n / 128))];
function signed(n) {
  const byte = n & 127;
  const rest = n >> 7;
  if ((rest === 0 && !(byte & 64)) || (rest === -1 && (byte & 64))) return [byte];
  return [byte | 128, ...signed(rest)];
}
const vec = items => [...unsigned(items.length), ...items.flat()];
const name = value => vec([...schema.encode(value)]);
const section = (id, bytes) => [id, ...unsigned(bytes.length), ...bytes];
const integer = 127;
const double = 124;
const signature = (params, result) => [96, ...vec(params), ...vec(result ? [integer] : [])];
const constant = n => [65, ...signed(n)];
const local = index => [32, index];
const text = '[{"bbox":[0,0,1,1],"confidence":0.9}]';
const empty = '[]';
const resultPtr = 256;
const emptyPtr = resultPtr + text.length;
const modelPath = 'assets/model.bin';
const weightsPtr = 128;
const outputState = 0;
const loadByte = [45, 0, 0];
const loadSignedByte = [44, 0, 0];

const weightedChannels = [0, 1, 2].flatMap((channel, index) => [
  ...local(0), ...constant(channel), 106, ...loadByte,
  ...constant(weightsPtr + channel), ...loadSignedByte, 108,
  ...(index ? [106] : []),
]);
const init = [
  ...constant(64), ...constant(modelPath.length), ...constant(0), ...constant(weightsPtr), ...constant(4),
  16, 0, ...constant(4), 71,
];
const processFrame = [
  ...constant(outputState), ...weightedChannels,
  ...constant(weightsPtr + 3), ...loadSignedByte, ...constant(4), 108, 106, ...constant(0), 74,
  54, 2, 0, ...constant(0),
];
const outputPointer = [
  ...constant(resultPtr), ...constant(emptyPtr), ...constant(outputState), 40, 2, 0, 27,
];
const outputLength = [
  ...constant(0), ...constant(text.length), ...constant(empty.length), ...constant(outputState), 40, 2, 0, 27,
  35, 0, 27,
];
const allocate = [
  ...local(0), ...constant(1024 + 65535), 106, ...constant(16), 118,
  63, 0, 107, 33, 1,
  ...local(1), ...constant(0), 74, 4, 64,
  ...local(1), 64, 0, ...constant(-1), 70, 4, 64, ...constant(0), 15, 11, 11,
  ...constant(1024),
];
const bodies = [
  allocate, [], [...init, ...constant(1), 36, 0], processFrame, outputPointer, outputLength, [],
].map((body, index) => {
  const instructions = index === 3 ? [...constant(0), 36, 0, ...body] : body;
  const locals = index === 0 ? [1, 1, integer] : [0];
  return [...unsigned(instructions.length + locals.length + 1), ...locals, ...instructions, 11];
});
const functionNames = ['cv_alloc', 'cv_free', 'cv_init', 'cv_process', 'cv_output_ptr', 'cv_output_len', 'cv_dispose'];
const data = (offset, value) => [0, ...constant(offset), 11, ...name(value)];
const wasm = Uint8Array.from([
  0, 97, 115, 109, 1, 0, 0, 0,
  ...section(1, vec([
    signature(Array(5).fill(integer), true), signature([integer], true), signature([integer, integer], false),
    signature([integer, integer], true), signature([integer, integer, integer, integer, double], true),
    signature([], true), signature([], false),
  ])),
  ...section(2, vec([[...name('cvval'), ...name('asset_read'), 0, 0]])),
  ...section(3, vec([1, 2, 3, 4, 5, 5, 6])),
  ...section(5, [1, 1, 1, ...unsigned(2048)]),
  ...section(6, [1, integer, 1, ...constant(0), 11]),
  ...section(7, vec([[...name('memory'), 2, 0], ...functionNames.map((key, i) => [...name(key), 0, i + 1])])),
  ...section(10, vec(bodies)),
  ...section(11, vec([data(64, modelPath), data(resultPtr, text + empty)])),
]);
await mkdir(path.join(output, 'assets'), { recursive: true });
await writeFile(path.join(output, 'assets/backend.wasm'), wasm);
await writeFile(path.join(output, modelPath), Uint8Array.of(2, 255, 255, 224));
