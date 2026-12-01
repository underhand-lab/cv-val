import { copyCliRuntimes } from './copy-cli-runtimes.mjs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import * as esbuild from 'esbuild';

const outfile = path.resolve('out/cli-dev/index.js');

await esbuild.build({
  entryPoints: [path.resolve('@packages/cv-val/cli/index.ts')],
  bundle: true,
  external: ['mediabunny', '@mediabunny/server'],
  outfile,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  logLevel: 'silent',
});

await esbuild.build({
  entryPoints: ['@packages/cv-val/cli/wasm/worker.ts'],
  outfile: path.join(path.dirname(outfile), 'wasm-worker.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
});

if (process.argv[2] === 'analyze') await copyCliRuntimes(path.dirname(outfile));

process.argv = ['node', outfile, ...process.argv.slice(2)];
await import(pathToFileURL(outfile).href);
