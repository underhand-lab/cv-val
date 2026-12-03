import { FEATURE_REGISTRY } from '@apps/FeatureRegistry';
import type { CVValData } from '@backend/cv-val/core/data/cvval-data';
import type { PipelineResult } from '@backend/pipeline/result';

export function applyPipelineOverlays(data: CVValData, result: PipelineResult) {
    const images = data.getRawImgList(0);
    const metadata = data.getVideoMetadata(0);
    if (!metadata || images?.length !== result.frames.length) throw new Error('Incomplete video session analysis');
    const { width, height } = metadata;
    if (!width || !height) throw new Error('Missing video dimensions');
    for (const type of ['pose', 'ball', 'bat'] as const) {
        if (!Object.hasOwn(result.targets, type)) continue;
        const config = FEATURE_REGISTRY[type];
        const feature = new config.DataClass();
        feature.initialize([metadata]);
        for (const frame of result.frames) {
            const items = frame.targets[type].items;
            if (type === 'pose') {
                const joints = items[0]?.joints as Record<string, {
                    x: number; y: number; z: number; world: { x: number; y: number; z: number }; visibility: number;
                }> | undefined;
                const points = joints && Object.fromEntries(Object.entries(joints).map(([name, point]) =>
                    [name, [point.world.x, point.world.y, point.world.z]]));
                const points2d = joints && Object.fromEntries(Object.entries(joints).map(([name, point]) =>
                    [name, [point.x / width, point.y / height, point.z / width]]));
                const visibility = joints && Object.fromEntries(Object.entries(joints).map(([name, point]) =>
                    [name, point.visibility]));
                feature.addDataAt(0, images[frame.frameIndex], {
                    landmarks3d: points ?? null, landmarks2dList: [points2d ?? null], visibilityScoreList: [visibility ?? null],
                });
            } else {
                const candidates = items.map(item => ({
                    bbox: [Number(item.x), Number(item.y), Number(item.width), Number(item.height)],
                    confidence: item.confidence ?? 1,
                })).sort((a, b) => Number(b.confidence) - Number(a.confidence));
                feature.addDataAt(0, images[frame.frameIndex], candidates);
            }
        }
        data.set(type, feature);
        if (config.tools.length) data.addAnalysisTools(type, config.tools);
        feature.setConf?.(config.defaultConf ?? 0.5);
    }
    for (const target of Object.keys(result.targets)) {
        data.registerResultLabel(target);
        data.setAnalysisSource(target, { packageId: result.packageId, packageVersion: result.packageVersion });
    }
    return Object.assign(Object.create(Object.getPrototypeOf(data)), data) as CVValData;
}
