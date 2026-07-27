import { pathToFileURL } from 'node:url';
import path from 'node:path';
import * as esbuild from 'esbuild';

const outfile = path.resolve('out/cli-dev/index.js');

await esbuild.build({
  entryPoints: [path.resolve('@packages/cv-val/cli/index.ts')],
  bundle: true,
  outfile,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  logLevel: 'silent',
});

process.argv = ['node', outfile, ...process.argv.slice(2)];
await import(pathToFileURL(outfile).href);
