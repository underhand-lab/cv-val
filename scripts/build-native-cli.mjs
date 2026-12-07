import { spawnSync } from 'node:child_process';
import { access, copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { prepareFFmpegBuildTools } from './ffmpeg-build-tools.mjs';

const root = process.cwd();
const target = process.env.CARGO_TARGET_DIR ?? path.join(root, 'out/native-build');
const output = path.join(root, 'out/native-cli');
const executable = process.platform === 'win32' ? 'cvval-cli.exe' : 'cvval-cli';
const library = process.platform === 'win32' ? 'onnxruntime.dll' : process.platform === 'darwin' ? 'libonnxruntime.dylib' : 'libonnxruntime.so';
const native = path.join(root, 'out/native');
const runtime = process.env.CV_VAL_ORT_LIBRARY ?? path.join(native, library);
const nativeExecutable = path.join(native, executable);
function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { stdio: 'inherit', env });
  if (result.error || result.status !== 0) throw result.error ?? new Error(`${command} failed (${result.status})`);
}
let binary;
const runtimeExists = await access(runtime).then(() => true, () => false);
const nativeExecutableExists = await access(nativeExecutable).then(() => true, () => false);
if (runtimeExists && nativeExecutableExists) {
  binary = nativeExecutable;
} else if (runtimeExists) {
  run('cargo', ['build', '--release', '--locked', '--manifest-path', 'backend/rust/native/Cargo.toml', '--bin', 'cvval-cli'],
    { ...prepareFFmpegBuildTools(), CARGO_TARGET_DIR: target });
  binary = path.join(target, 'release', executable);
} else {
  if (process.env.CV_VAL_ORT_LIBRARY) throw new Error(`ONNX Runtime not found: ${runtime}`);
  run(process.execPath, ['scripts/build-native.mjs']);
  binary = path.join(native, executable);
}
await mkdir(output, { recursive: true });
await copyFile(binary, path.join(output, executable));
await copyFile(runtime, path.join(output, library));
console.log(`Built native CLI at ${output}`);
