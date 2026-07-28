import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const tempDir = await mkdtemp(path.join(os.tmpdir(), 'cv-val-cli-analyze-'));
const input = path.join(tempDir, 'sample.mp4');
await writeFile(input, Buffer.from('mock video input'));

function run(args) {
  const result = spawnSync(process.execPath, ['scripts/run-cli.mjs', ...args], {
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    console.error(result.stderr || result.stdout);
    process.exit(result.status ?? 1);
  }
  return JSON.parse(result.stdout);
}

const extensions = { pose: 'cvp', ball: 'cvbl', bat: 'cvbt' };

for (const type of Object.keys(extensions)) {
  const analyzed = run(['analyze', '--input', input, '--type', type, '--frames', '2', '--mock', '--json']);
  if (!analyzed.ok || analyzed.summary.type !== type || analyzed.summary.frameCount !== 2) {
    throw new Error(`analyze contract failed for ${type}`);
  }

  const output = analyzed.outputs[0];
  if (!output.endsWith(`.${extensions[type]}`)) {
    throw new Error(`unexpected output extension for ${type}: ${output}`);
  }

  const validated = run(['validate', '--input', output, '--json']);
  if (!validated.ok || validated.summary.valid !== true || validated.summary.frameCount !== 2) {
    throw new Error(`generated analysis validation failed for ${type}`);
  }
}

await rm(tempDir, { recursive: true, force: true });
console.log('cli analyze smoke test passed');
