import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { prepareFFmpegBuildTools } from './ffmpeg-build-tools.mjs';

execFileSync(process.execPath, ['scripts/verify-pipeline-contract.mjs'], { stdio: 'inherit' });
execFileSync('cargo', ['test', '--release', '--locked', '--manifest-path',
  'backend/rust/native/Cargo.toml', '--test', 'contract'], {
  stdio: 'inherit',
  env: { ...prepareFFmpegBuildTools(), CARGO_TARGET_DIR: process.env.CARGO_TARGET_DIR ?? resolve('out/native-build') },
});
