import { PIPELINE_RESULT_LIMIT } from '../../../models/pipeline/result';
import type { UnifiedHeader } from './format';

export const ANALYSIS_HEADER_LIMIT = 64 * 1024 ** 2;
export interface Range { offset: number; size: number }

export function checkedRange(total: number, offset: number, size: number): Range {
    if (!Number.isSafeInteger(size) || size < 0 || size > total - offset) {
        throw new Error('Invalid analysis file section size');
    }
    return { offset, size };
}

export function readUnifiedSections<T>(header: UnifiedHeader, take: (size: number) => T) {
    if (!header || !Array.isArray(header.analyses) || !Array.isArray(header.videoMetadata)) {
        throw new Error('Invalid unified analysis header');
    }
    const video = take(header.videoSize);
    const analyses = header.analyses.map(entry => {
        if (!entry || typeof entry.type !== 'string') throw new Error('Invalid analysis entry');
        return { type: entry.type, range: take(entry.size) };
    });
    if ((header.pipelineSize ?? 0) > PIPELINE_RESULT_LIMIT) throw new Error('Pipeline result exceeds size limit');
    const savedPipeline = header.pipelineSize === undefined ? undefined : take(header.pipelineSize);
    return { video, analyses, savedPipeline };
}
