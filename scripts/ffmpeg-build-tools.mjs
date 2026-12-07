import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

function run(program, args, env = process.env) {
  const result = spawnSync(program, args, { encoding: 'utf8', stdio: 'inherit', env });
  if (result.error || result.status !== 0) throw result.error ?? new Error(`${program} failed (${result.status})`);
}

function available(program, args = ['--version'], env = process.env) {
  return spawnSync(program, args, { stdio: 'ignore', env }).status === 0;
}

function findLibclang(directories) {
  for (const directory of directories.filter(Boolean)) {
    if (!existsSync(directory)) continue;
    if (readdirSync(directory).some(file => /^libclang(\.so|\.dylib|\.dll)/i.test(file))) return directory;
  }
}

function prepareMacOS(env) {
  const developer = spawnSync('xcode-select', ['-p'], { encoding: 'utf8' }).stdout.trim();
  const xcodeLibclang = findLibclang([
    path.join(developer, 'Toolchains', 'XcodeDefault.xctoolchain', 'usr', 'lib'),
    path.join(developer, 'usr', 'lib'),
  ]);
  let brewLibclang;
  if (available('brew')) {
    const prefix = spawnSync('brew', ['--prefix', 'llvm'], { encoding: 'utf8' }).stdout.trim();
    brewLibclang = findLibclang([path.join(prefix, 'lib')]);
  }
  const needsNasm = process.arch === 'x64' && !available('nasm', ['-v']);
  if (needsNasm || (!xcodeLibclang && !brewLibclang)) {
    if (!available('brew')) throw new Error('Homebrew is required to install NASM and LLVM for this macOS build');
    run('brew', ['install', ...[needsNasm && 'nasm', !xcodeLibclang && !brewLibclang && 'llvm'].filter(Boolean)]);
    const prefix = spawnSync('brew', ['--prefix', 'llvm'], { encoding: 'utf8' }).stdout.trim();
    brewLibclang = findLibclang([path.join(prefix, 'lib')]);
  }
  env.LIBCLANG_PATH ??= xcodeLibclang ?? brewLibclang;
}

function prepareLinux(env) {
  const libclang = () => findLibclang(['/usr/lib/llvm-21/lib', '/usr/lib/llvm-20/lib', '/usr/lib/llvm-19/lib',
    '/usr/lib/llvm-18/lib', '/usr/lib/llvm-17/lib', '/usr/lib/llvm-16/lib', '/usr/lib/x86_64-linux-gnu', '/usr/lib']);
  if (!available('cc') || !available('make') || !available('nasm', ['-v']) || !libclang()) {
    const apt = ['apt-get'];
    if (process.getuid?.() !== 0) {
      if (!available('sudo', ['--version'])) throw new Error('Install build-essential, nasm, and libclang-dev with apt');
      apt.unshift('sudo');
    }
    run(apt[0], [...apt.slice(1), 'update']);
    run(apt[0], [...apt.slice(1), 'install', '--yes', 'build-essential', 'nasm', 'libclang-dev']);
  }
  env.LIBCLANG_PATH ??= libclang();
}

function msvcEnvironment(env) {
  if (available('where.exe', ['cl.exe'], env)) return env;
  const vswhere = 'C:\\Program Files (x86)\\Microsoft Visual Studio\\Installer\\vswhere.exe';
  if (!existsSync(vswhere)) throw new Error('Visual Studio C++ Build Tools are required (install the Desktop development with C++ workload)');
  const found = spawnSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' });
  const installation = found.status === 0 ? found.stdout.trim() : '';
  const devcmd = path.join(installation, 'Common7', 'Tools', 'VsDevCmd.bat');
  if (!installation || !existsSync(devcmd)) throw new Error('Visual Studio C++ Build Tools are required (install the Desktop development with C++ workload)');
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  // cmd.exe strips the outer quotes after /s /c and parses the inner batch path.
  const command = `"call "${devcmd}" -arch=${arch} 1>&2 && set"`;
  const result = spawnSync('cmd.exe', ['/d', '/s', '/c', command], {
    encoding: 'utf8', env, windowsVerbatimArguments: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Could not load the Visual Studio C++ build environment (${result.status}): ${result.stderr.trim()}`);
  }
  const initialized = {};
  for (const line of result.stdout.split(/\r?\n/)) {
    const separator = line.indexOf('=');
    if (separator > 0) initialized[line.slice(0, separator).toUpperCase()] = line.slice(separator + 1);
  }
  return initialized;
}

function prepareWindows(env) {
  const root = env.MSYS2_ROOT ?? ['C:\\tools\\msys64', 'C:\\msys64'].find(existsSync);
  if (!root && available('choco', ['--version'])) run('choco', ['install', 'msys2', '--yes', '--no-progress']);
  const msysRoot = root ?? ['C:\\tools\\msys64', 'C:\\msys64'].find(existsSync);
  if (!msysRoot) throw new Error('Install MSYS2 (or set MSYS2_ROOT) to provide sh, make, and NASM');
  const bash = path.join(msysRoot, 'usr', 'bin', 'bash.exe');
  run(bash, ['-lc', 'pacman -S --needed --noconfirm make nasm diffutils']);
  const llvm = env.LLVM_HOME ?? 'C:\\Program Files\\LLVM';
  if (!findLibclang([path.join(llvm, 'bin')])) {
    if (!available('choco', ['--version'])) throw new Error('Chocolatey or LLVM is required to install libclang');
    run('choco', ['install', 'llvm', '--yes', '--no-progress']);
  }
  const buildEnv = msvcEnvironment(env);
  const gitUsrBin = env.PROGRAMFILES ? path.join(env.PROGRAMFILES, 'Git', 'usr', 'bin') : undefined;
  const pathEntries = buildEnv.PATH.split(path.delimiter).filter(entry => !gitUsrBin || path.resolve(entry).toLowerCase() !== path.resolve(gitUsrBin).toLowerCase());
  buildEnv.PATH = [path.join(llvm, 'bin'), ...pathEntries, path.join(msysRoot, 'usr', 'bin')].filter(Boolean).join(path.delimiter);
  buildEnv.LIBCLANG_PATH ??= path.join(llvm, 'bin');
  return buildEnv;
}

export function prepareFFmpegBuildTools() {
  if (process.platform === 'win32') {
    // Windows treats environment variable names as case-insensitive.
    const env = Object.fromEntries(Object.entries(process.env).map(([key, value]) => [key.toUpperCase(), value]));
    return prepareWindows(env);
  }
  const env = { ...process.env };
  if (process.platform === 'darwin') prepareMacOS(env);
  else if (process.platform === 'linux') prepareLinux(env);
  else throw new Error(`Unsupported FFmpeg build platform: ${process.platform}`);
  return env;
}
