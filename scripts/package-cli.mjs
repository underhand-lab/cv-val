import { chmod, cp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const windows = process.platform === 'win32';
const node = await realpath(process.execPath);
const license = process.env.CV_VAL_NODE_LICENSE
  ?? path.resolve(path.dirname(node), ...(windows ? [] : ['..']), 'LICENSE');
const output = path.resolve('out/cli-package');
const runtime = path.join(output, 'runtime');
const app = path.join(output, 'app');

await rm(output, { recursive: true, force: true });
await mkdir(runtime, { recursive: true });
await cp(node, path.join(runtime, windows ? 'node.exe' : 'node'));
await cp(license, path.join(runtime, 'LICENSE'));
await cp('out/cli', app, { recursive: true, verbatimSymlinks: true });
await writeFile(path.join(app, 'package.json'), '{"type":"module"}\n');
if (windows) await writeFile(path.join(output, 'cv-val.cmd'), [
  '@echo off',
  '"%~dp0runtime\\node.exe" "%~dp0app\\index.js" %*',
  'exit /b %errorlevel%',
  '',
].join('\r\n'));
if (!windows) {
  const launcher = path.join(output, 'cv-val');
  await writeFile(launcher, [
    '#!/bin/sh',
    'case $0 in */*) DIR=${0%/*} ;; *) DIR=. ;; esac',
    'ROOT=$(CDPATH= cd -- "$DIR" && pwd) || exit 1',
    'exec "$ROOT/runtime/node" "$ROOT/app/index.js" "$@"',
    '',
  ].join('\n'));
  await chmod(launcher, 0o755);
}
console.log(`Packaged CLI for ${process.platform}-${process.arch} with Node ${process.version}`);
