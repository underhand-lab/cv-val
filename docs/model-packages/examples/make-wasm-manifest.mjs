import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';

const [root, id, resultType, model, config] = process.argv.slice(2);
const backend = 'assets/backend.wasm';
const pathPattern = /^assets\/(?:[a-z0-9][a-z0-9._-]*\/)*[a-z0-9][a-z0-9._-]*$/;

if (!root || !id || id.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) ||
    !['pose', 'ball', 'bat'].includes(resultType) || !model || process.argv.length > 7) {
  throw new Error('Usage: node make-wasm-manifest.mjs <directory> <id> <pose|ball|bat> <model-path> [config-path]');
}

const files = [];
let size = 0;
async function collect(directory) {
  const source = path.join(root, directory);
  if (!(await lstat(source)).isDirectory()) throw new Error(`Expected a directory: ${directory}`);
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const relative = `${directory}/${entry.name}`;
    if (relative.length > 240 || !pathPattern.test(relative) || relative.split('/').some(
      part => part.endsWith('.') || /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/.test(part),
    )) throw new Error(`Invalid asset path: ${relative}`);
    if (entry.isDirectory()) {
      await collect(relative);
    } else {
      const file = path.join(root, relative);
      const info = await lstat(file);
      if (!info.isFile() || info.size < 1) throw new Error(`Invalid asset file: ${relative}`);
      size += info.size;
      if (size > 512 * 1024 * 1024 || files.length >= 1023) throw new Error('Model package is too large');
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(file)) hash.update(chunk);
      files.push({ path: relative, size: info.size, sha256: hash.digest('hex') });
    }
  }
}

await collect('assets');
const required = config === undefined ? [backend, model] : [backend, model, config];
if (new Set(required).size !== required.length || !required.every(name => files.some(file => file.path === name))) {
  throw new Error('Backend, model, and optional config must name distinct existing assets');
}

const manifest = { schemaVersion: 2, id, version: '1.0.0', label: id, resultType,
  backend: { abiVersion: 1, path: backend }, model, config, files };
const json = JSON.stringify(manifest, null, 2) + '\n';
if (Buffer.byteLength(json) > 256 * 1024) throw new Error('Manifest is too large');
process.stdout.write(json);
