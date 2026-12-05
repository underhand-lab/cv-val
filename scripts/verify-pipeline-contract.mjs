import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const temp = await mkdtemp(join(tmpdir(), 'cvval-pipeline-'));
try {
  const outfile = join(temp, 'contract.mjs');
  await build({
    stdin: { resolveDir: process.cwd(), contents: `
      export * from './backend/javascript/models/pipeline/manifest';
      export * from './backend/javascript/models/pipeline/result';
      export { ModelStore } from './backend/javascript/models/node/store';
    ` },
    bundle: true, platform: 'node', format: 'esm', outfile,
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  const { readPipelineManifest, readTargetSchemas, inferenceTiming, validatePipelineResult, ModelStore } =
    await import(pathToFileURL(outfile).href);
  const fixtures = 'backend/contracts/fixtures';
  const loadFixture = async name => JSON.parse(await readFile(join(fixtures, name + '.json'), 'utf8'));
  const documents = { manifest: await loadFixture('ball-manifest'), result: await loadFixture('ball-result') };
  const ballManifest = readPipelineManifest(JSON.stringify(documents.manifest));
  const ballSchemas = await readTargetSchemas(ballManifest,
    path => readFile(join('public/external/models/v3/yolo11n-ball', path), 'utf8'));
  for (const { document, pointer, value, valid } of await loadFixture('ball-cases')) {
    assert.ok(Object.hasOwn(documents, document));
    const input = structuredClone(documents[document]);
    if (pointer) {
      const path = pointer.slice(1).split('/');
      const key = path.pop();
      const parent = path.reduce((object, segment) => object[segment], input);
      assert.ok(Object.hasOwn(parent, key), pointer);
      parent[key] = value;
    }
    const validate = () => document === 'manifest'
      ? readPipelineManifest(JSON.stringify(input))
      : validatePipelineResult(input, ballManifest, ballSchemas);
    if (valid) assert.doesNotThrow(validate, document + pointer);
    else assert.throws(validate, document + pointer);
  }
  const target = 'club.pitching-rubber';
  const definition = { type: 'object', properties: { x: { type: 'number' } }, required: ['x'] };
  const fixture = {
    schemaVersion: 3, id: 'rubber', label: 'Pitching rubber', version: '1.0.0',
    files: ['assets/model.onnx', 'assets/prepare.wasm', 'assets/map.wasm', 'assets/result.json'].map(path => ({
      path, size: 1, sha256: '0'.repeat(64),
    })),
    targets: { [target]: { label: 'Rubber', schemaId: target + '.position.v1', schema: 'assets/result.json' } },
    stages: [
      { id: 'prepare', type: 'wasm', module: 'assets/prepare.wasm',
        inputs: { frame: { type: 'frame', from: '$input.frame' } }, outputs: { tensor: 'tensor' } },
      { id: 'detect', type: 'onnx', model: 'assets/model.onnx',
        inputs: { images: { type: 'tensor', from: '$prepare.tensor' } }, outputs: { detections: 'tensor' } },
      { id: 'map', type: 'wasm', module: 'assets/map.wasm',
        inputs: { detections: { type: 'tensor', from: '$detect.detections' } }, outputs: { result: 'result' } },
    ],
    outputs: { [target]: '$map.result' },
  };
  const read = value => readPipelineManifest(JSON.stringify(value));
  const manifest = read(fixture);
  assert.throws(() => read({ ...fixture, files: fixture.files.slice(1) }), /Missing or invalid pipeline asset/);
  assert.throws(() => read({ ...fixture, stages: [...fixture.stages].reverse() }), /Invalid input port/);
  const parts = { ...fixture, files: [...fixture.files, { ...fixture.files[0], path: 'assets/part.bin' }] };
  const [preprocess, detect, map] = parts.stages;
  assert.doesNotThrow(() => read({ ...parts, stages: [preprocess, { ...detect, modelParts: ['assets/part.bin'] }, map] }));
  assert.throws(() => read({ ...parts, stages: [preprocess, { ...detect, modelParts: ['assets/missing.bin'] }, map] }), /Missing or invalid pipeline asset/);
  assert.throws(() => read({ ...parts, stages: [preprocess, { ...detect, modelParts: ['assets/part.bin', 'assets/part.bin'] }, map] }), /Invalid ONNX model parts/);
  assert.throws(() => read({ ...fixture, outputs: { [target]: '$detect.detections' } }), /Missing result port/);
  const readSchema = async () => JSON.stringify(definition);
  const schemas = await readTargetSchemas(manifest, readSchema);
  const schema = schemas.get(target);
  await assert.rejects(readTargetSchemas(manifest, readSchema, new Map([[schema.id, 'f'.repeat(64)]])), /schema conflict/);
  await assert.rejects(readTargetSchemas(manifest, async () => JSON.stringify({ ...definition, $ref: 'https://example.invalid' })), /Unsupported target schema keyword/);
  const first = inferenceTiming({ frameIndex: 0, timestampUs: 500 });
  const second = inferenceTiming({ frameIndex: 1, timestampUs: 501 }, first);
  assert.deepEqual(second, { frameIndex: 1, timestampUs: 501, inferenceTimestampMs: 2 });
  assert.throws(() => inferenceTiming({ frameIndex: 2, timestampUs: 499 }, second), /presentation frame timing/);
  const result = {
    schemaVersion: 1, packageId: 'rubber', packageVersion: '1.0.0',
    targets: { [target]: schema },
    frames: [{ frameIndex: 0, timestampUs: 500, targets: { [target]: { status: 'detected', items: [{ x: 2 }] } } }],
  };
  validatePipelineResult(result, manifest, schemas);
  assert.throws(() => validatePipelineResult({
    ...result, frames: [{ ...result.frames[0], inferenceTimestampMs: 1 }],
  }, manifest, schemas), /Invalid pipeline result frame/);
  result.frames[0].targets[target].items[0].x = 'invalid';
  assert.throws(() => validatePipelineResult(result, manifest, schemas), /Invalid target result/);
  async function makeZip(label, model, schemaDefinition, corrupt = false) {
    const directory = join(temp, label);
    const files = {
      'assets/model.onnx': Buffer.of(8, 1),
      'assets/prepare.wasm': Buffer.of(0, 97, 115, 109, 1, 0, 0, 0),
      'assets/map.wasm': Buffer.of(0, 97, 115, 109, 1, 0, 0, 0),
      'assets/result.json': Buffer.from(JSON.stringify(schemaDefinition)),
    };
    await mkdir(join(directory, 'assets'), { recursive: true });
    const declarations = [];
    for (const [path, bytes] of Object.entries(files)) {
      declarations.push({ path, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
      await writeFile(join(directory, path), corrupt && path.endsWith('.wasm') ? Buffer.alloc(bytes.length) : bytes);
    }
    await writeFile(join(directory, 'manifest.json'), JSON.stringify({ ...model, files: declarations }));
    const zip = join(temp, label + '.zip');
    execFileSync('zip', ['-qrD', zip, 'manifest.json', 'assets'], { cwd: directory });
    return zip;
  }

  const store = new ModelStore(join(temp, 'store'));
  const installed = await store.install(await makeZip('valid', fixture, definition), 'zip');
  assert.equal(installed.executionAvailable, true);
  assert.equal(installed.targets[target].label, 'Rubber');
  const changed = { ...definition, required: [] };
  await assert.rejects(store.install(await makeZip('conflict', { ...fixture, version: '1.1.0' }, changed), 'zip'), /schema conflict/);
  await assert.rejects(store.install(await makeZip('other', { ...fixture, id: 'another' }, changed), 'zip'), /schema conflict/);
  await assert.rejects(store.install(await makeZip('corrupt', { ...fixture, version: '1.1.0' }, definition, true), 'zip'), /SHA-256/);
  assert.deepEqual(await store.list(), [installed]);
  const updated = await store.install(await makeZip('updated', { ...fixture, version: '1.1.0' }, definition), 'zip');
  assert.equal(updated.version, '1.1.0');
  assert.deepEqual(await store.list(), [updated]);
  console.log('Pipeline package, schema, result and presentation timing contracts passed');
} finally {
  await rm(temp, { recursive: true, force: true });
}
