// Measures decoding, analysis time and peak memory of the built native CLI, always on the CPU.
import { spawn, spawnSync } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';
import { createSampleVideo } from './performance-sample.mjs';

const { values } = parseArgs({ options: {
  runs: { type: 'string', default: '3' },
  models: { type: 'string', default: 'yolo11n-ball,yolo11m-ball,yolo11x-ball,mediapipe-pose-lite,mediapipe-pose-heavy' },
  output: { type: 'string', default: 'out/performance' },
  'skip-long': { type: 'boolean', default: false },
} });
const runs = Number(values.runs);
if (!Number.isInteger(runs) || runs < 1 || runs > 10) throw new Error('--runs must be 1–10');
if (!['darwin', 'win32'].includes(process.platform)) throw new Error('Only macOS and Windows are supported');

const root = process.cwd(), windows = process.platform === 'win32';
const executable = path.join(root, 'out/native', windows ? 'cvval-cli.exe' : 'cvval-cli');
const shortFrames = 30, longFrames = 1800;
const temporary = await mkdtemp(path.join(os.tmpdir(), 'cvval-performance-'));
const env = {
  ...process.env,
  CV_VAL_ORT_LIBRARY: path.join(root, 'out/native', windows ? 'onnxruntime.dll' : 'libonnxruntime.dylib'),
  CV_VAL_MODEL_STORE: path.join(temporary, 'store'),
  // The CLI then works in the process that is measured, instead of a child, and on the CPU.
  CVVAL_INTERNAL_ORT_WORKER: '1',
  CVVAL_INTERNAL_ORT_CPU: '1',
};

/** Prints the peak memory of the process whose ID it reads, until that process ends. */
function watchPeak() {
  const script = `$p = Get-Process -Id ([int][Console]::In.ReadLine())
    while (-not $p.HasExited) { $p.Refresh(); [Console]::WriteLine($p.PeakWorkingSet64); Start-Sleep -Milliseconds 50 }`;
  const watcher = spawn('powershell.exe', ['-NoProfile', '-Command', script], { stdio: ['pipe', 'pipe', 'ignore'] });
  let output = '';
  watcher.stdout.on('data', chunk => { output += chunk; });
  const closed = new Promise(resolve => { watcher.once('close', resolve); watcher.once('error', resolve); });
  return {
    start(pid) { watcher.stdin.end(`${pid}\n`); },
    async peak() { await closed; return Math.max(0, ...output.split(/\s+/).map(Number).filter(Number.isFinite)); },
  };
}

async function measure(args) {
  const watcher = windows ? watchPeak() : undefined;
  // PowerShell takes a moment to start, which must not hide the beginning of a short run.
  if (watcher) await new Promise(resolve => setTimeout(resolve, 2000));
  const started = performance.now();
  const child = windows ? spawn(executable, args, { cwd: temporary, env })
    : spawn('/usr/bin/time', ['-l', executable, ...args], { cwd: temporary, env });
  if (child.pid) watcher?.start(child.pid);
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-16384); });
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
  const seconds = (performance.now() - started) / 1000;
  if (code !== 0) throw new Error(`${args.join(' ')} failed (${code})\n${stdout}${stderr}`);
  const peak = watcher ? await watcher.peak() : Number(/(\d+)\s+maximum resident set size/.exec(stderr)?.[1] ?? 0);
  return { seconds, memoryMB: peak ? Math.round(peak / 1024 ** 2) : null, summary: JSON.parse(stdout).summary };
}

async function repeat(name, frames, count, args, prepare) {
  const results = [];
  for (let run = 0; run < count; run++) {
    await prepare?.();
    const result = await measure([...args, '--json', '--quiet']);
    if (result.summary.frameCount !== frames) throw new Error(`${name}: expected ${frames} frames, got ${result.summary.frameCount}`);
    results.push(result);
  }
  const seconds = results.map(result => +result.seconds.toFixed(2)).sort((a, b) => a - b);
  const memory = results.map(result => result.memoryMB).filter(value => value !== null);
  const entry = { name, frames, seconds, medianSeconds: seconds[Math.floor((count - 1) / 2)],
    memoryMB: memory.length ? Math.max(...memory) : null };
  console.log(`${name}: ${entry.medianSeconds}s (${seconds.join(', ')}), ${entry.memoryMB ?? '?'} MB`);
  return entry;
}

function table(report) {
  const { machine } = report;
  return [
    `### ${machine.os} · ${machine.cpu} · ${machine.cores}코어 · ${machine.memoryGB}GB`, '',
    '1080p 60fps 합성 영상을 CPU로 처리했다. 시간에는 모델 준비가 포함된다. 사람이 없는 영상이라 자세 분석은 실제 영상과 다를 수 있다.', '',
    '| 항목 | 프레임 | 중앙값 | 최소~최대 | 최대 메모리 |', '| --- | ---: | ---: | ---: | ---: |',
    ...report.results.map(({ name, frames, seconds, medianSeconds, memoryMB }) =>
      `| ${name} | ${frames} | ${medianSeconds}초 | ${seconds[0]}~${seconds.at(-1)}초 | ${memoryMB === null ? '측정 못 함' : `${memoryMB}MB`} |`), '',
  ].join('\n');
}

try {
  const short = path.join(temporary, 'short.mp4'), long = path.join(temporary, 'long.mp4');
  const saved = path.join(temporary, 'saved.frames');
  await createSampleVideo(short, shortFrames);
  const results = [await repeat('디코딩과 저장', shortFrames, runs, ['decode', '--input', short, '--frames-dir', saved],
    () => rm(saved, { recursive: true, force: true }))];
  const analyze = (input, model) => ['analyze', '--input', input, '--model', model,
    '--model-root', path.join(root, 'public/external/models'), '--output', path.join(temporary, 'result.json')];
  for (const model of values.models.split(',')) results.push(await repeat(model, shortFrames, runs, analyze(saved, model)));
  if (!values['skip-long']) {
    // Too long to be saved, so this also covers decoding during the analysis.
    await createSampleVideo(long, longFrames);
    results.push(await repeat('30초 영상, yolo11n-ball', longFrames, 1, analyze(long, 'yolo11n-ball')));
  }
  const commit = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout?.trim();
  const system = windows ? os.version() : `macOS ${spawnSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).stdout.trim()}`;
  const report = {
    commit, date: new Date().toISOString(),
    machine: { os: `${system} (${os.arch()})`, cpu: os.cpus()[0]?.model.trim(), cores: os.cpus().length,
      memoryGB: Math.round(os.totalmem() / 1024 ** 3) },
    results,
  };
  const output = path.resolve(values.output);
  await mkdir(output, { recursive: true });
  await writeFile(path.join(output, 'performance.json'), JSON.stringify(report, null, 2) + '\n');
  await writeFile(path.join(output, 'performance.md'), table(report));
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, table(report));
  console.log(`\n${await readFile(path.join(output, 'performance.md'), 'utf8')}`);
} finally {
  await rm(temporary, { recursive: true, force: true, maxRetries: 5 });
}
