import { CVValData } from '@backend/cv-val/core/data/cvval-data';
import { readHiddenEventFrames, readTimelineEvents } from '@backend/cv-val/core/data/timeline-event';
import type { VideoMetadata } from '@backend/cv-val/core/types/video-metadata';
import type { UnifiedHeader } from '../../../../../backend/javascript/packages/cv-val/compat/format';
import { PIPELINE_RESULT_LIMIT } from '@backend/pipeline/result';
import { FORMATS, getFormat } from './formats';

type LoadVideo = (files: Blob[], data: CVValData) => Promise<CVValData>;

const extensions = new Map<string, string>(
    Object.entries(FORMATS).map(([type, config]) => [config.extension, type]),
);
export const ANALYSIS_FILE_EXTENSIONS = [...extensions.keys(), '.cvval'];

export async function restoreAnalysisFile(
    name: string, header: UnifiedHeader | undefined, entries: string[],
    read: (index: number) => Promise<Blob>, data = new CVValData(),
) {
    data.setName(name);
    if (header) {
        data.setAllVideoMetadata(header.videoMetadata as VideoMetadata[]);
        data.setPluginResults((header.analysisTools ?? {}) as Parameters<CVValData['setPluginResults']>[0]);
        data.timelineEvents = readTimelineEvents(header.events);
        data.hiddenEventFrames = readHiddenEventFrames(header.hiddenEventFrames);
    }
    for (const [index, type] of entries.entries()) {
        const config = getFormat(type);
        if (!config) continue;
        const analysis = new config.DataClass();
        await analysis.loadFromFile(new File([await read(index)], `data${config.extension}`));
        data.set(type, analysis);
        if (!header) {
            const metadata: VideoMetadata[] = [];
            for (let index = 0; ; index++) {
                const video = analysis.getVideoMetadata(index);
                if (!video) break;
                metadata.push(video);
            }
            data.setAllVideoMetadata(metadata);
        }
    }
    return data;
}

export async function convertAnalysisFile(file: File, loadVideo: LoadVideo, onPipeline?: (source: string) => void): Promise<CVValData> {
    const extension = /\.[^.]+$/.exec(file.name)?.[0].toLowerCase();
    if (!extension || !ANALYSIS_FILE_EXTENSIONS.includes(extension)) throw new Error('Unsupported analysis file extension');
    const little = extension !== '.cvval';
    let offset = 0;
    function take(size: number) {
        if (!Number.isSafeInteger(size) || size < 0 || size > file.size - offset) throw new Error('Invalid analysis section size');
        const part = file.slice(offset, offset + size);
        offset += size;
        return part;
    }
    async function uint() {
        return new DataView(await take(4).arrayBuffer()).getUint32(0, little);
    }
    const json = take(await uint());
    if (little) {
        const count = await uint();
        const videos: Blob[] = [];
        for (let index = 0; index < count; index++) videos.push(take(await uint()));
        const data = videos[0] ? await loadVideo([videos[0]], new CVValData()) : new CVValData();
        return restoreAnalysisFile(file.name, undefined, [extensions.get(extension)!],
            async () => new Blob([file.slice(0, 4), json, new Uint8Array(4)]), data);
    }
    const header: UnifiedHeader = JSON.parse(await json.text());
    if (!header || !Array.isArray(header.analyses) || !Array.isArray(header.videoMetadata)) {
        throw new Error('Invalid unified analysis header');
    }
    const video = take(header.videoSize);
    const entries = header.analyses.map(entry => ({ type: entry.type, section: take(entry.size) }));
    if ((header.pipelineSize ?? 0) > PIPELINE_RESULT_LIMIT) throw new Error('Pipeline result exceeds size limit');
    const pipeline = take(header.pipelineSize ?? 0);
    if (pipeline.size && onPipeline) onPipeline(await pipeline.text());
    const data = video.size ? await loadVideo([video], new CVValData()) : new CVValData();
    return restoreAnalysisFile(file.name, header, entries.map(entry => entry.type), async index => entries[index].section, data);
}
