import { pipelineTargets } from './pipeline-targets';
import type { CVValData } from '@backend/cv-val/core/data/cvval-data';
import type { PipelineResult } from '@backend/pipeline/result';

export function applyPipelineOverlays(data: CVValData, result: PipelineResult) {
    const images = data.getRawImgList(0);
    const metadata = data.getVideoMetadata(0);
    if (!metadata || images?.length !== result.frames.length) throw new Error('Incomplete video session analysis');
    const { width, height } = metadata;
    if (!width || !height) throw new Error('Missing video dimensions');
    for (const [type, create] of Object.entries(pipelineTargets)) {
        if (!Object.hasOwn(result.targets, type)) continue;
        const target = create(metadata);
        for (const frame of result.frames) {
            target.add(images[frame.frameIndex] as ImageBitmap, frame.targets[type].items);
        }
        if ('setConf' in target.data) target.data.setConf(0.5);
        data.set(type, target.data);
    }
    for (const target of Object.keys(result.targets)) {
        data.registerResultLabel(target);
        data.setAnalysisSource(target, { packageId: result.packageId, packageVersion: result.packageVersion });
    }
    return Object.assign(Object.create(Object.getPrototypeOf(data)), data) as CVValData;
}
