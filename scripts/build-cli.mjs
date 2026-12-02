import { copyCliRuntimes } from './copy-cli-runtimes.mjs';
import { chmod, cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import * as esbuild from 'esbuild';

const desktop = process.argv.includes('--desktop');
const outdir = path.resolve(desktop ? 'out/desktop-cli' : 'out/cli');
const outfile = path.join(outdir, 'index.js');

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

await esbuild.build({
  entryPoints: desktop
    ? {
      'desktop-worker': '@packages/cv-val/cli/desktop-worker.ts',
      'wasm-worker': '@packages/cv-val/cli/wasm/worker.ts',
      'pipeline-worker': '@packages/cv-val/cli/pipeline/worker.ts',
    }
    : { index: '@packages/cv-val/cli/index.ts' },
  bundle: true,
  external: ['mediabunny', '@mediabunny/server'],
  outdir,
  outExtension: { '.js': desktop ? '.mjs' : '.js' },
  platform: 'node',
  format: 'esm',
  target: 'node24',
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  logLevel: 'silent',
});

await copyCliRuntimes(outdir);

if (process.platform === 'darwin') {
  const include = process.env.CV_VAL_NODE_INCLUDE ?? path.resolve(path.dirname(process.execPath), '../include/node');
  if (existsSync(path.join(include, 'node_api.h'))) {
    const build = spawnSync('clang++', ['-std=c++17', '-O2', '-bundle', '-undefined', 'dynamic_lookup',
      '-I', include, '-framework', 'OpenGL', '@packages/cv-val/cli/wasm/native-cgl-addon.cc',
      '-o', path.join(outdir, 'native-cgl.node')], { stdio: 'inherit' });
    if (build.error || build.status !== 0) throw build.error ?? new Error('Native GPU build failed');
  } else {
    console.warn('Node headers unavailable, building CLI with CPU inference');
  }
}

if (!desktop) {
  await esbuild.build({
    entryPoints: {
      'wasm-worker': '@packages/cv-val/cli/wasm/worker.ts',
      'pipeline-worker': '@packages/cv-val/cli/pipeline/worker.ts',
    },
    outdir,
    outExtension: { '.js': '.mjs' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  });

  await chmod(outfile, 0o755);
  await cp(path.resolve('public/external/models'), path.join(outdir, 'models'), { recursive: true });
  console.log(`built ${path.relative(process.cwd(), outfile)}`);
} else {
  console.log('built desktop CLI and Wasm worker');
}
