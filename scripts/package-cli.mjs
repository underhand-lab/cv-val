import { cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

const output = path.resolve('out/cli-package');
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(path.resolve('out/cli'), output, { recursive: true, verbatimSymlinks: true });
console.log(`Packaged native CLI for ${process.platform}-${process.arch}`);
