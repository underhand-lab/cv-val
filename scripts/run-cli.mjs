import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const executable = path.resolve('out/cli', process.platform === 'win32' ? 'cv-val.exe' : 'cv-val');
if (!existsSync(executable)) {
  const build = spawnSync(process.execPath, ['scripts/build-cli.mjs'], { stdio: ['ignore', 'ignore', 'inherit'] });
  if (build.error || build.status !== 0) throw build.error ?? new Error(`CLI build failed (${build.status})`);
}
const result = spawnSync(executable, process.argv.slice(2), { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
