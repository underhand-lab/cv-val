import { createReadStream, createWriteStream } from 'node:fs';
import { open } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

import { PIPELINE_RESULT_LIMIT } from '../../../models/pipeline/result';
import type { LegacyType, UnifiedHeader } from './format';

export interface Range { offset: number; size: number }

class Scanner {
    offset = 0;

    constructor(private file: FileHandle, private size: number, private signal?: AbortSignal) {}

    take(size: number): Range {
        this.signal?.throwIfAborted();
        if (!Number.isSafeInteger(size) || size < 0 || size > this.size - this.offset) {
            throw new Error('Invalid analysis file section size');
        }
        const range = { offset: this.offset, size };
        this.offset += size;
        return range;
    }

    async read(range: Range) {
        const bytes = Buffer.alloc(range.size);
        const result = await this.file.read(bytes, 0, range.size, range.offset);
        if (result.bytesRead !== range.size) throw new Error('Incomplete analysis file section');
        return bytes;
    }

    async uint(little: boolean) {
        const bytes = await this.read(this.take(4));
        return little ? bytes.readUInt32LE() : bytes.readUInt32BE();
    }
}

export async function scanContainer(path: string, type?: LegacyType, signal?: AbortSignal) {
    await using file = await open(path, 'r');
    const { size } = await file.stat();
    const scan = new Scanner(file, size, signal);
    const jsonSize = await scan.uint(!!type);
    const json = scan.take(jsonSize);
    const videos: Range[] = [];
    const analyses: { type: string; range: Range }[] = [];
    if (type) {
        const count = await scan.uint(true);
        for (let index = 0; index < count; index++) videos.push(scan.take(await scan.uint(true)));
        analyses.push({ type, range: { offset: 0, size: json.offset + json.size } });
        return { videos, analyses, header: undefined, savedPipeline: undefined };
    }
    if (json.size > 64 * 1024 ** 2) throw new Error('Analysis header exceeds size limit');
    const header: UnifiedHeader = JSON.parse((await scan.read(json)).toString('utf8'));
    if (!header || !Array.isArray(header.analyses) || !Array.isArray(header.videoMetadata)) {
        throw new Error('Invalid unified analysis header');
    }
    const video = scan.take(header.videoSize);
    if (video.size) videos.push(video);
    for (const entry of header.analyses) {
        if (!entry || typeof entry.type !== 'string') throw new Error('Invalid analysis entry');
        analyses.push({ type: entry.type, range: scan.take(entry.size) });
    }
    if ((header.pipelineSize ?? 0) > PIPELINE_RESULT_LIMIT) throw new Error('Pipeline result exceeds size limit');
    const savedPipeline = header.pipelineSize === undefined ? undefined : scan.take(header.pipelineSize);
    return { header, videos, analyses, savedPipeline };
}

export async function copySection(path: string, range: Range, dest: string, trailer?: Buffer, signal?: AbortSignal) {
    const input = range.size ? createReadStream(path, {
        start: range.offset, end: range.offset + range.size - 1,
    }) : [];
    const parts = Readable.from((async function* () {
        let length = 0;
        for await (const chunk of input) {
            length += chunk.length;
            yield chunk;
        }
        if (length !== range.size) throw new Error('Incomplete analysis file section');
        if (trailer) yield trailer;
    })());
    await pipeline(parts, createWriteStream(dest, { flags: 'wx' }), { signal });
}
