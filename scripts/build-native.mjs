import { spawnSync } from 'node:child_process';
import { access, chmod, cp, mkdir, mkdtemp, readdir, readFile, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { prepareFFmpegBuildTools } from './ffmpeg-build-tools.mjs';

const platform = process.platform, arch = process.arch;
if (!['darwin', 'linux', 'win32'].includes(platform) || !['arm64', 'x64'].includes(arch)) {
  throw new Error(`Unsupported native platform: ${platform}-${arch}`);
}
const root = process.cwd(), output = path.join(root, 'out/native');
const buildEnv = prepareFFmpegBuildTools();
const buildDir = process.env.CARGO_TARGET_DIR ?? path.join(root, 'out/native-build');
const cargoTarget = process.env.CARGO_BUILD_TARGET;
const cargoReleaseDir = path.join(buildDir, ...(cargoTarget ? [cargoTarget] : []), 'release');
const executable = platform === 'win32' ? 'cvval-cli.exe' : 'cvval-cli';
const library = platform === 'win32' ? 'onnxruntime.dll' : platform === 'darwin' ? 'libonnxruntime.dylib' : 'libonnxruntime.so';
const sourceLibrary = platform === 'win32' ? 'onnxruntime.dll' : platform === 'darwin' ? 'libonnxruntime.1.31.1.dylib' : 'libonnxruntime.so.1';
const temporary = await mkdtemp(path.join(os.tmpdir(), 'cvval-runtime-'));
let ffmpegLogWatcher;
let ffmpegLogWatcherError;
let ffmpegLogPrinted = false;
async function printFFmpegConfigureLogs() {
  async function search(directory) {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return [];
    }
    const found = [];
    for (const entry of entries) {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) found.push(...await search(entryPath));
      else if (entry.isFile() && entry.name.toLowerCase() === 'config.log' && /ffmpeg|ffbuild/i.test(entryPath)) found.push(entryPath);
    }
    return found;
  }
  const logs = await search(buildDir);
  for (const log of logs) {
    console.error(`===== FFmpeg configure log: ${log} =====`);
    console.error(await readFile(log, 'utf8'));
    ffmpegLogPrinted = true;
  }
}
if (process.platform === 'win32') {
  ffmpegLogWatcher = (async () => {
    while (!ffmpegLogPrinted) {
      await printFFmpegConfigureLogs();
      await delay(250);
    }
  })().catch(error => { ffmpegLogWatcherError = error; });
}
function run(program, args, options = {}) {
  const result = spawnSync(program, args, { stdio: 'inherit', ...options });
  if (result.error || result.status !== 0) throw result.error ?? new Error(`${program} failed (${result.status})`);
}
try {
  let source = process.env.CV_VAL_ORT_LIBRARY;
  if (!source) {
    const args = ['install', '--prefix', temporary, '--no-save', '--no-package-lock',
      '--no-audit', '--no-fund', '--ignore-scripts', 'onnxruntime-node@1.31.1'];
    if (platform === 'win32') {
      const npmExecPath = process.env.npm_execpath;
      const npmCli = path.basename(npmExecPath ?? '') === 'npm-cli.js'
        ? npmExecPath
        : path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
      run(process.execPath, [npmCli, ...args]);
    } else {
      run('npm', args);
    }
    source = path.join(temporary, 'node_modules/onnxruntime-node/bin/napi-v6', platform, arch, sourceLibrary);
  }
  await access(source);
  run('cargo', ['build', '--release', '--locked', '--manifest-path', 'backend/rust/native/Cargo.toml', '--bin', 'cvval-cli'],
    { env: { ...buildEnv, CARGO_TARGET_DIR: buildDir } });
  await mkdir(output, { recursive: true });
  await cp(path.join(cargoReleaseDir, executable), path.join(output, executable));
  const destination = path.join(output, library);
  if (await realpath(source) !== await realpath(destination).catch(() => undefined)) await cp(source, destination);
  if (platform !== 'win32') await chmod(path.join(output, executable), 0o755);
  console.log(`Built native analysis for ${platform}-${arch}`);
} catch (error) {
  if (process.platform === 'win32') {
    await printFFmpegConfigureLogs();
    if (!ffmpegLogPrinted) console.error(`No FFmpeg configure config.log was created under ${buildDir}.`);
    if (ffmpegLogWatcherError) console.error(`FFmpeg log watcher failed: ${ffmpegLogWatcherError.message}`);
  }
  throw error;
} finally {
  if (ffmpegLogWatcher) {
    ffmpegLogPrinted = true;
    await ffmpegLogWatcher;
  }
  await rm(temporary, { recursive: true, force: true });
}
