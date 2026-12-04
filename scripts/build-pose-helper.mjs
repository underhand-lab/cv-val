import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const python = process.env.CV_VAL_BUILD_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const root = path.resolve('out/pose-build');
const ready = path.join(root, 'ready');
rmSync(ready, { force: true });
const result = spawnSync(python, [
  '-m', 'PyInstaller', '--noconfirm', '--clean', '--onedir', '--name', 'cv-val-pose',
  '--distpath', path.join(root, 'dist'), '--workpath', path.join(root, 'work'), '--specpath', root,
  '--collect-data', 'mediapipe', '--collect-binaries', 'mediapipe',
  'backend/javascript/packages/cv-val/cli/native/pose-worker.py',
], { stdio: 'inherit', env: { ...process.env, PYINSTALLER_CONFIG_DIR: path.join(root, 'cache') } });
if (result.error || result.status !== 0) {
  throw new Error('Pose helper build failed. Install requirements-cli-test.txt in the build Python environment.', { cause: result.error });
}
writeFileSync(ready, '');
