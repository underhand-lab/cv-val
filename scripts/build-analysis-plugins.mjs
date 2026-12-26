import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const crate = path.join(root, 'scripts/model-packages/analysis-plugins');
const wasm = path.join(crate, 'target/wasm32-unknown-unknown/release/cvval_analysis_plugins.wasm');
const output = path.join(root, 'public/external/plugins');
const definitions = [
  ['pose-angle', 'Angle Analysis', { pose: ['pose.joints.v2'] }],
  ['pose-angle-velocity', 'Angle Velocity Analysis', { pose: ['pose.joints.v2'] }],
  ['pose-joint-velocity', 'Velocity Analysis', { pose: ['pose.joints.v2'] }],
  ['pose-joint-height', 'Height Analysis', { pose: ['pose.joints.v2'] }],
  ['pose-grf', 'Ground Reaction Force (GRF)', { pose: ['pose.joints.v2'] }],
  ['ball-speed-angle', 'Ball Analysis', { ball: ['ball.bbox.v2'] }, '1.1.0'],
  ['bat-bbox-series', 'Bat Bounding Box', { bat: ['bat.bbox.v1', 'bat.mask.v1'] }, '1.1.0'],
];

execFileSync('cargo', ['build', '--manifest-path', path.join(crate, 'Cargo.toml'), '--offline', '--target', 'wasm32-unknown-unknown', '--release'], {
  cwd: root, stdio: 'inherit', env: {
    ...process.env,
    RUSTFLAGS: [process.env.RUSTFLAGS, '-C link-arg=--max-memory=134217728'].filter(Boolean).join(' '),
  },
});
const module = await readFile(wasm);
const sha256 = createHash('sha256').update(module).digest('hex');
for (const [id, label, targets, version = '1.0.0'] of definitions) {
  const directory = path.join(output, id);
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'plugin.wasm'), module);
  const manifest = {
    schemaVersion: 1, id, name: id, version, label, abiVersion: 1,
    module: 'plugin.wasm', requiresLabels: Object.keys(targets),
    input: { schema: 'cvval.primary-result.v1', targets },
    output: { schema: 'cvval.analysis-series.v1' },
    limits: { memoryBytes: 134217728, fuel: 5000000000 },
    files: [{ path: 'plugin.wasm', size: module.length, sha256 }],
  };
  await writeFile(path.join(directory, 'plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}
execFileSync('cargo', [
  'test', '--manifest-path', path.join(root, 'backend/rust/native/Cargo.toml'), '--offline',
  '--test', 'plugin_runtime', 'executes_each_built_analysis_plugin_in_wasmtime', '--', '--ignored',
], { cwd: root, stdio: 'inherit', env: { ...process.env, CVVAL_ANALYSIS_PLUGIN_ROOT: output } });
process.stdout.write(`Built ${definitions.length} analysis plugin packages (${module.length} bytes each)\n`);
