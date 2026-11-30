import { copyCliRuntimes } from './copy-cli-runtimes.mjs';
import { chmod, cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import * as esbuild from 'esbuild';

const desktop = process.argv.includes('--desktop');
const outdir = path.resolve(desktop ? 'out/desktop-cli' : 'out/cli');
const outfile = path.join(outdir, 'index.js');

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

await esbuild.build({
  entryPoints: desktop
    ? { 'desktop-worker': '@packages/cv-val/cli/desktop-worker.ts', 'wasm-worker': '@packages/cv-val/cli/wasm/worker.ts' }
    : { index: '@packages/cv-val/cli/index.ts' },
  bundle: true,
  outdir,
  outExtension: { '.js': desktop ? '.mjs' : '.js' },
  platform: 'node',
  format: 'esm',
  target: 'node24',
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  logLevel: 'silent',
});

await copyCliRuntimes(outdir);

if (!desktop) {
  await esbuild.build({
    entryPoints: ['@packages/cv-val/cli/wasm/worker.ts'],
    outfile: path.join(path.dirname(outfile), 'wasm-worker.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
  });

  await chmod(outfile, 0o755);
  await cp(path.resolve('public/external/models'), path.join(outdir, 'models'), { recursive: true });
  console.log(`built ${path.relative(process.cwd(), outfile)}`);
} else {
  console.log('built desktop CLI and Wasm worker');
}
