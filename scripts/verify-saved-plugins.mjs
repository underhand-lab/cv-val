import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import path from 'node:path';
import os from 'node:os';

const executable = process.argv[2] ?? 'out/native/cvval-cli';
const directory = await mkdtemp(path.join(os.tmpdir(), 'cvval-saved-plugin-test-'));
const service = spawn(executable, ['service'], { stdio: ['pipe', 'pipe', 'inherit'] });
const replies = createInterface({ input: service.stdout })[Symbol.asyncIterator]();

async function request(message) {
    service.stdin.write(JSON.stringify(message) + '\n');
    for (;;) {
        const { done, value } = await replies.next();
        assert.ok(!done, 'Native service closed before replying');
        const reply = JSON.parse(value);
        if (reply.kind === 'error') throw new Error(reply.message);
        if (reply.kind === 'result') return reply.value;
    }
}

try {
    const storeRoot = path.join(directory, 'store');
    await request({ op: 'sync-default-plugins', storeRoot, pluginRoot: path.resolve('public/external/plugins') });
    const schema = JSON.parse(await readFile('public/external/models/v3/yolo11n-ball/assets/result.json', 'utf8'));
    const pipeline = {
        schemaVersion: 1, packageId: 'yolo11n-ball', packageVersion: '3.1.0',
        targets: { ball: { id: 'ball.bbox.v2', sha256: '', definition: schema } },
        frames: [0, 1].map(frameIndex => ({
            frameIndex, timestampUs: frameIndex * 33333,
            targets: { ball: { status: 'detected', items: [{ x: frameIndex, y: 2, width: 3, height: 4 }] } },
        })),
    };
    const source = path.join(directory, 'pipeline.json');
    const fill = { op: 'run-missing-plugins', storeRoot, source, fps: 30 };
    await writeFile(source, JSON.stringify(pipeline));
    const calculated = await request(fill);
    assert.deepEqual(calculated.pluginErrors, []);
    assert.deepEqual(Object.keys(calculated.analysisTools), ['ball-speed-angle']);
    await writeFile(source, JSON.stringify({ ...pipeline, analysisTools: calculated.analysisTools }));
    assert.deepEqual((await request(fill)).analysisTools, {});
    await writeFile(source, JSON.stringify(pipeline));
    assert.deepEqual((await request({ ...fill, disabledPlugins: ['ball-speed-angle'] })).analysisTools, {});
    const requested = { ...fill, plugins: ['ball-speed-angle'] };
    assert.deepEqual(Object.keys((await request(requested)).analysisTools), ['ball-speed-angle']);
    await assert.rejects(request({ ...fill, plugins: ['pose-grf'] }), /incompatible/);
    await assert.rejects(request({ ...fill, plugins: ['unknown-plugin'] }), /not installed/);
    await assert.rejects(request({ ...requested, disabledPlugins: ['bat-bbox-series'] }), /cannot be combined/);
    await writeFile(source, JSON.stringify({ ...pipeline, analysisTools: calculated.analysisTools }));
    assert.deepEqual((await request(requested)).analysisTools, {});
    // Runs before ball-speed-angle and fails, because one unit of fuel is not enough.
    const failing = path.join(directory, 'ball-failing');
    await cp('public/external/plugins/ball-speed-angle', failing, { recursive: true });
    const manifest = JSON.parse(await readFile(path.join(failing, 'plugin.json'), 'utf8'));
    await writeFile(path.join(failing, 'plugin.json'), JSON.stringify({
        ...manifest, id: 'ball-failing', name: 'ball-failing', limits: { ...manifest.limits, fuel: 1 },
    }));
    await request({ op: 'install-plugin', storeRoot, source: failing });
    await writeFile(source, JSON.stringify(pipeline));
    const partial = await request(fill);
    assert.deepEqual(Object.keys(partial.analysisTools), ['ball-speed-angle']);
    assert.deepEqual(partial.pluginErrors.map(({ id }) => id), ['ball-failing']);
    console.log('Native saved-result plugin backfill verified');
} finally {
    service.stdin.end();
    if (service.exitCode === null) await new Promise(resolve => service.once('close', resolve));
    await rm(directory, { recursive: true, force: true });
}
