import { copyCliRuntimes } from './copy-cli-runtimes.mjs';
import { cp, mkdir, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import * as esbuild from 'esbuild';

const desktop = process.argv.includes('--desktop');
if (!desktop) {
  const built = spawnSync(process.execPath, ['scripts/build-native-cli.mjs'], { stdio: 'inherit' });
  if (built.error || built.status !== 0) throw built.error ?? new Error(`Native CLI build failed (${built.status})`);
  const directory = path.resolve('out/cli');
  await rm(directory, { recursive: true, force: true });
  await mkdir(directory, { recursive: true });
  const name = process.platform === 'win32' ? 'cv-val.exe' : 'cv-val';
  const source = process.platform === 'win32' ? 'cvval-cli.exe' : 'cvval-cli';
  const library = process.platform === 'win32' ? 'onnxruntime.dll' : process.platform === 'darwin' ? 'libonnxruntime.dylib' : 'libonnxruntime.so';
  await cp(path.resolve('out/native-cli', source), path.join(directory, name));
  await cp(path.resolve('out/native-cli', library), path.join(directory, library));
  await cp(path.resolve('docs/guide/ai-agents.md'), path.join(directory, 'AGENTS.md'));
  const models = path.resolve('public/external/models/v3');
  const heavyModel = path.join(models, 'mediapipe-pose-heavy');
  await cp(models, path.join(directory, 'models/v3'), {
    recursive: true,
    filter: source => source !== heavyModel && !source.startsWith(heavyModel + path.sep),
  });
  console.log(`built ${path.relative(process.cwd(), path.join(directory, name))}`);
  process.exit(0);
}
const outdir = path.resolve('out/desktop-cli');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await esbuild.build({
  entryPoints: {
    'desktop-worker': 'backend/javascript/packages/cv-val/cli/desktop-worker.ts',
    'pipeline-worker': 'backend/javascript/packages/cv-val/cli/pipeline/worker.ts',
  },
  bundle: true,
  external: ['mediabunny', '@mediabunny/server'],
  outdir,
  outExtension: { '.js': '.mjs' },
  platform: 'node',
  format: 'esm',
  target: 'node24',
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  logLevel: 'silent',
});
await copyCliRuntimes(outdir);
console.log('built desktop CLI and pipeline worker');
