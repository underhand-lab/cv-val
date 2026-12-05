import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { scanContainer, copySection } from './container';
import { legacyTypes, type UnifiedHeader } from './format';

export async function cacheAnalysis(root: string, name: string, source: string | Uint8Array, signal?: AbortSignal) {
    const extension = path.extname(name).toLowerCase();
    const type = Object.hasOwn(legacyTypes, extension) ? legacyTypes[extension as keyof typeof legacyTypes] : undefined;
    if (!type && extension !== '.cvval') throw new Error('Unsupported analysis file extension');
    await mkdir(root, { recursive: true });
    const directory = await mkdtemp(path.join(root, 'analysis-'));
    const close = () => rm(directory, { recursive: true, force: true });
    try {
        const input = typeof source === 'string' ? source : path.join(directory, 'input');
        if (typeof source !== 'string') await writeFile(input, source, { signal });
        const { header, videos, analyses, savedPipeline } = await scanContainer(input, type, signal);
        const videoPaths: string[] = [];
        const dataPaths: { type: string; path: string }[] = [];
        for (const [index, video] of videos.entries()) {
            const dest = path.join(directory, `video-${index}.mp4`);
            await copySection(input, video, dest, undefined, signal);
            videoPaths.push(dest);
        }
        for (const [index, analysis] of analyses.entries()) {
            const dest = path.join(directory, `data-${index}`);
            await copySection(input, analysis.range, dest, type ? Buffer.alloc(4) : undefined, signal);
            dataPaths.push({ type: analysis.type, path: dest });
        }
        const pipelinePath = savedPipeline?.size ? path.join(directory, 'pipeline.json') : undefined;
        if (pipelinePath && savedPipeline) await copySection(input, savedPipeline, pipelinePath, undefined, signal);
        if (typeof source !== 'string') await rm(input);
        signal?.throwIfAborted();
        return {
            directory, close, header, type, videoPaths, pipelinePath,
            entries: dataPaths.map(entry => entry.type),
            read(index: number) {
                const entry = dataPaths[index];
                if (!entry) throw new Error('Unknown analysis data entry');
                return readFile(entry.path);
            },
        };
    } catch (error) {
        await close();
        throw error;
    }
}

export type AnalysisCache = Awaited<ReturnType<typeof cacheAnalysis>>;

function sizeHeader(size: number, little: boolean) {
    const bytes = Buffer.alloc(4);
    if (little) bytes.writeUInt32LE(size);
    else bytes.writeUInt32BE(size);
    return bytes;
}

export async function saveAnalysis(cache: AnalysisCache, dest: string, header: Partial<UnifiedHeader>,
    analyses: { type: string; bytes: Uint8Array }[], signal?: AbortSignal, pipelineResult?: string) {
    // Stage beside the chosen destination so a failed write cannot replace the saved file.
    const directory = await mkdtemp(path.join(path.dirname(dest), '.cvval-save-'));
    const staged = path.join(directory, 'data');
    try {
        async function* content() {
            if (cache.type) {
                const analysis = analyses.find(entry => entry.type === cache.type);
                if (!analysis || analysis.bytes.byteLength < 8) throw new Error('Missing analysis data');
                const view = new DataView(analysis.bytes.buffer, analysis.bytes.byteOffset, analysis.bytes.byteLength);
                const end = 4 + view.getUint32(0, true);
                if (end + 4 !== analysis.bytes.byteLength || view.getUint32(end, true) !== 0) {
                    throw new Error('Invalid analysis data');
                }
                yield analysis.bytes.subarray(0, end);
                yield sizeHeader(cache.videoPaths.length, true);
                for (const video of cache.videoPaths) {
                    yield sizeHeader((await stat(video)).size, true);
                    yield* createReadStream(video);
                }
                return;
            }
            const video = cache.videoPaths[0];
            const entries = [...analyses];
            for (const [index, type] of cache.entries.entries()) {
                if (!analyses.some(entry => entry.type === type)) entries.push({ type, bytes: await cache.read(index) });
            }
            const pipelineBytes = pipelineResult === undefined ? undefined : Buffer.from(pipelineResult);
            const pipelineSize = pipelineBytes?.byteLength ?? (cache.pipelinePath ? (await stat(cache.pipelinePath)).size : undefined);
            const bytes = Buffer.from(JSON.stringify({
                ...header, version: cache.header?.version ?? '1.0',
                pipelineSize,
                videoSize: video ? (await stat(video)).size : 0,
                analyses: entries.map(({ type, bytes }) => ({ type, size: bytes.byteLength })),
            }));
            yield sizeHeader(bytes.byteLength, false);
            yield bytes;
            if (video) yield* createReadStream(video);
            for (const analysis of entries) yield analysis.bytes;
            if (pipelineBytes) yield pipelineBytes;
            else if (cache.pipelinePath) yield* createReadStream(cache.pipelinePath);
        }
        await pipeline(Readable.from(content()), createWriteStream(staged, { flags: 'wx' }), { signal });
        signal?.throwIfAborted();
        await rename(staged, dest);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
}
