import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import electron from 'electron';

const profile = await mkdtemp(join(tmpdir(), 'cvval-desktop-smoke-'));
const env = { ...process.env, CVVAL_DESKTOP_TEST_PROFILE: profile };
delete env.ELECTRON_RUN_AS_NODE;
try {
  const child = spawn(electron, [...process.argv.slice(2), 'scripts/verify-desktop-app.mjs'], { env, stdio: 'inherit' });
  const timer = setTimeout(() => child.kill(), 120_000);
  try {
    const { code, signal } = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code, signal }));
    });
    assert.equal(code, 0, `Desktop smoke test failed (${signal ?? code})`);
  } finally {
    clearTimeout(timer);
  }
} finally {
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
