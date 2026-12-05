import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = await mkdtemp(path.join(os.tmpdir(), 'cvval-compat-check-'));
try {
    const bundle = path.join(root, 'compat.mjs');
    await build({
        stdin: { resolveDir: process.cwd(), contents: `
            export { cacheAnalysis, saveAnalysis } from './backend/javascript/packages/cv-val/compat/session';
            export { convertAnalysisFile, restoreAnalysisFile } from './frontend/shared/packages/cv-val-ui/compat/analysis-file-converters';
            export { applyPipelineOverlays } from './frontend/shared/apps/workspace/results/pipeline-overlays';
            export { registerAnalysisTools } from './frontend/shared/packages/cv-val-ui/compat/tools/register';
            export { CVValData } from './backend/javascript/packages/cv-val/core/data/cvval-data';
        ` },
        bundle: true, platform: 'node', format: 'esm', outfile: bundle,
    });
    const { cacheAnalysis, saveAnalysis, convertAnalysisFile, restoreAnalysisFile, registerAnalysisTools, applyPipelineOverlays, CVValData } =
        await import(pathToFileURL(bundle).href);
    const cacheRoot = path.join(root, 'cache');
    const metadata = { width: 640, height: 480, fps: 30, frameCount: 1, duration: 1 };
    const video = Buffer.from('video section fixture');
    function uint(value, little = true) {
        const bytes = Buffer.alloc(4);
        if (little) bytes.writeUInt32LE(value);
        else bytes.writeUInt32BE(value);
        return bytes;
    }
    function section(object, little = true) {
        const json = Buffer.from(JSON.stringify(object));
        return Buffer.concat([uint(json.length, little), json]);
    }
    const single = section({ metadata: [metadata], ballList: [{ candidates: [], selectedIdx: -1 }] });
    const legacyData = Buffer.concat([single, uint(0)]);
    for (const includeVideo of [true, false]) {
        const input = path.join(root, 'input.cvbl');
        const original = Buffer.concat([single, uint(Number(includeVideo)), ...(includeVideo ? [uint(video.length), video] : [])]);
        await writeFile(input, original);
        const cache = await cacheAnalysis(cacheRoot, 'input.cvbl', input);
        assert.deepEqual(cache.entries, ['ball']);
        assert.deepEqual(await cache.read(0), legacyData);
        assert.deepEqual(await Promise.all(cache.videoPaths.map(file => readFile(file))), includeVideo ? [video] : []);
        const output = path.join(root, 'output.cvbl');
        await saveAnalysis(cache, output, {}, [{ type: 'ball', bytes: legacyData }]);
        assert.deepEqual(await readFile(output), original);
        assert.deepEqual(await readFile(input), original);
        await cache.close();
    }

    const header = {
        version: '1.0', videoMetadata: [metadata], videoSize: video.length,
        analyses: [{ type: 'ball', size: legacyData.length }],
        events: [{ frameIndex: 0, kind: 'manual', name: 'start' }], hiddenEventFrames: [0], analysisTools: { sample: { value: 1 } },
    };
    const unified = Buffer.concat([section(header, false), video, legacyData]);
    const browser = await convertAnalysisFile(new File([unified], 'input.cvval'), async ([source], data) => {
        assert.deepEqual(Buffer.from(await source.arrayBuffer()), video);
        return data;
    });
    assert.ok(browser.getDataStore().get('ball'));
    assert.deepEqual(browser.timelineEvents, header.events);
    const cache = await cacheAnalysis(cacheRoot, 'input.cvval', unified);
    assert.deepEqual(await readFile(cache.videoPaths[0]), video);
    const restored = await restoreAnalysisFile('input.cvval', cache.header, cache.entries, async index => new Blob([await cache.read(index)]));
    registerAnalysisTools(restored, 'ball');
    assert.ok(restored.getDataStore().get('ball'));
    assert.ok(Object.keys(restored.getAnalysisToolManager().getAllTools()).length);
    assert.deepEqual(restored.timelineEvents, header.events);
    assert.deepEqual(restored.hiddenEventFrames, header.hiddenEventFrames);
    assert.deepEqual(restored.getPluginResults(), header.analysisTools);
    const withStoredTool = await restoreAnalysisFile('input.cvval', { ...cache.header, analysisTools: {
        'ball-speed-angle': { values: {} },
    } }, cache.entries, async index => new Blob([await cache.read(index)]));
    registerAnalysisTools(withStoredTool, 'ball');
    assert.deepEqual(withStoredTool.getAnalysisToolManager().getAllTools(), {});
    const output = path.join(root, 'output.cvval');
    const savedPipeline = JSON.stringify({ test: 'saved primary observations' });
    await saveAnalysis(cache, output, header, [{ type: 'ball', bytes: legacyData }], undefined, savedPipeline);
    const reopened = await cacheAnalysis(cacheRoot, 'output.cvval', output);
    assert.deepEqual(reopened.header, { ...header, pipelineSize: Buffer.byteLength(savedPipeline) });
    assert.equal(await readFile(reopened.pipelinePath, 'utf8'), savedPipeline);
    let browserPipeline;
    await convertAnalysisFile(new File([await readFile(output)], 'input.cvval'), async (_videos, data) => data,
        source => { browserPipeline = source; });
    assert.equal(browserPipeline, savedPipeline);
    assert.deepEqual(await reopened.read(0), legacyData);
    await reopened.close();
    await cache.close();

    await assert.rejects(cacheAnalysis(cacheRoot, 'broken.cvval', unified.subarray(0, -1)));
    await assert.rejects(cacheAnalysis(cacheRoot, 'cancelled.cvval', unified, AbortSignal.abort()));
    assert.deepEqual(await readdir(cacheRoot), []);

    const data = new CVValData();
    data.setVideoMetadata([metadata]);
    data.setRawImgList([{}], 0);
    const targets = { pose: {}, ball: {}, bat: {}, custom: {} };
    const result = applyPipelineOverlays(data, {
        packageId: 'fixture', packageVersion: '1', targets,
        frames: [{ frameIndex: 0, targets: {
            pose: { items: [{ joints: { nose: { x: 32, y: 24, z: 0, world: { x: 1, y: 2, z: 3 }, visibility: 1 } } }] },
            ball: { items: [{ x: 1, y: 2, width: 3, height: 4 }] },
            bat: { items: [{ x: 5, y: 6, width: 7, height: 8 }] },
            custom: { items: [] },
        } }],
    });
    for (const type of ['pose', 'ball', 'bat']) assert.ok(result.getDataStore().get(type));
    assert.deepEqual(result.getAnalysisSource('custom'), { packageId: 'fixture', packageVersion: '1' });
    assert.ok(result.getResultLabels().includes('custom'));
    console.log('Compatibility cache and pipeline overlays verified');
} finally {
    await rm(root, { recursive: true, force: true });
}
