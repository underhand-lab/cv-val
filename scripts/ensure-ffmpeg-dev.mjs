import { spawnSync } from 'node:child_process';

const platform = process.platform;
const arch = process.arch;

function run(program, args, options = {}) {
  const result = spawnSync(program, args, { stdio: 'inherit', ...options });
  if (result.error || result.status !== 0) throw result.error ?? new Error(`${program} failed (${result.status})`);
}

function hasFfmpegDev() {
  const result = spawnSync('pkg-config', ['--exists', 'libavformat', 'libavcodec', 'libavutil', 'libswscale']);
  return result.status === 0;
}

if (!['darwin', 'win32'].includes(platform) || !['arm64', 'x64'].includes(arch)) {
  throw new Error(`Unsupported FFmpeg development dependency platform: ${platform}-${arch}`);
}

if (platform === 'darwin' && !hasFfmpegDev()) {
  if (spawnSync('brew', ['--version'], { stdio: 'ignore' }).status !== 0) {
    throw new Error('FFmpeg development libraries are missing and Homebrew is unavailable');
  }
  run('brew', ['install', 'ffmpeg']);
} else if (platform === 'win32') {
  const root = process.env.VCPKG_INSTALLATION_ROOT ?? process.env.VCPKG_ROOT;
  const vcpkg = root && `${root}\\vcpkg.exe`;
  if (!vcpkg) throw new Error('VCPKG_INSTALLATION_ROOT or VCPKG_ROOT is required to install FFmpeg for MSVC');
  const listing = spawnSync(vcpkg, ['list', 'ffmpeg:x64-windows'], { encoding: 'utf8' });
  if (listing.error) throw listing.error;
  if (listing.status !== 0 || !listing.stdout.includes('ffmpeg:x64-windows')) run(vcpkg, ['install', 'ffmpeg:x64-windows']);
}

if (platform === 'darwin' && !hasFfmpegDev()) throw new Error('FFmpeg development libraries are still unavailable through pkg-config');
console.log(`FFmpeg development libraries are ready for ${platform}-${arch}`);
