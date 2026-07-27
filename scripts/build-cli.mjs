import { chmod, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import * as esbuild from 'esbuild';

const outdir = path.resolve('out/cli');
const outfile = path.join(outdir, 'index.js');

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

await esbuild.build({
  entryPoints: [path.resolve('@packages/cv-val/cli/index.ts')],
  bundle: true,
  outfile,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  logLevel: 'silent',
});

await chmod(outfile, 0o755);
console.log(`built ${path.relative(process.cwd(), outfile)}`);
