import { FORMATS } from '@cv-val-ui/compat/formats';
import type { PipelineResult } from '@backend/pipeline/result';
import type { VideoMetadata } from '@backend/cv-val/core/types/video-metadata';

type Items = PipelineResult['frames'][number]['targets'][string]['items'];
interface Joint {
    x: number;
    y: number;
    z: number;
    world: { x: number; y: number; z: number };
    visibility: number;
}

function trackCandidates(items: Items) {
    return items.map(item => ({
        bbox: [Number(item.x), Number(item.y), Number(item.width), Number(item.height)] as [number, number, number, number],
        confidence: Number(item.confidence ?? 1),
        ...(Array.isArray(item.outline) && { outline: item.outline as [number, number][] }),
    })).sort((a, b) => b.confidence - a.confidence);
}

export const pipelineTargets = {
    pose(metadata: VideoMetadata) {
        const data = new FORMATS.pose.DataClass();
        data.initialize([metadata]);
        const { width, height } = metadata;
        return { data, add(image: ImageBitmap, items: Items) {
            const joints = items[0]?.joints as Record<string, Joint> | undefined;
            const map = <T,>(fn: (point: Joint) => T) => joints
                ? Object.fromEntries(Object.entries(joints).map(([name, point]) => [name, fn(point)]))
                : null;
            data.addDataAt(0, image, {
                landmarks3d: map(point => [point.world.x, point.world.y, point.world.z] as [number, number, number]),
                landmarks2dList: [map(point => [point.x / width!, point.y / height!, point.z / width!] as [number, number, number])],
                visibilityScoreList: [map(point => point.visibility)],
            });
        } };
    },
    ball(metadata: VideoMetadata) {
        const data = new FORMATS.ball.DataClass();
        data.initialize([metadata]);
        return { data, add(image: ImageBitmap, items: Items) {
            const candidates = trackCandidates(items).map(({ bbox, confidence }) => ({
                bbox, confidence, classId: 0, x: bbox[0], y: bbox[1], width: bbox[2], height: bbox[3],
            }));
            data.addDataAt(0, image, candidates);
        } };
    },
    bat(metadata: VideoMetadata) {
        const data = new FORMATS.bat.DataClass();
        data.initialize([metadata]);
        return { data, add(image: ImageBitmap, items: Items) {
            data.addDataAt(0, image, trackCandidates(items).map(candidate => ({ ...candidate, maskConfidenceMap: [] })));
        } };
    },
};
