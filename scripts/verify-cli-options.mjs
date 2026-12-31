import { spawnSync } from 'node:child_process';

const result = spawnSync(process.execPath, ['scripts/run-cli.mjs', '--help'], {
  encoding: 'utf8',
});

if (result.status !== 0) {
  console.error(result.stderr || result.stdout);
  process.exit(result.status ?? 1);
}

for (const token of ['inspect', 'validate', 'export', 'models', 'analyze', 'decode', '--frames-dir', '--type', '--frames', '--mock', '--json', '--quiet', '--verbose', '--config', '--cwd', '--model-root']) {
  if (!result.stdout.includes(token)) {
    console.error(`missing help token: ${token}`);
    process.exit(1);
  }
}

const analyzeHelp = spawnSync(process.execPath, ['scripts/run-cli.mjs', 'analyze', '--help'], {
  encoding: 'utf8',
});
if (analyzeHelp.status !== 0 || !analyzeHelp.stdout.startsWith('Usage: cv-val analyze')) {
  console.error('missing analyze help');
  process.exit(1);
}

console.log('cli options smoke test passed');
