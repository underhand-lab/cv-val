import { MediabunnyImageListToVideo } from "@shared/service/image-list-to-video/media-bunny";
import { CVValData } from '@backend/cv-val/core/data/cvval-data';

export class CVValFileHandler {
    /**
     * 통합 데이터 저장 (.cvval)
     * [Header Size (4B)][Header JSON][Video Blob][Analysis Blobs...]
     */
    static async toBlob(cvValData: CVValData, savedPipeline?: string): Promise<Blob> {
        await cvValData.waitForVideo?.();
        const imageList = cvValData.getImageListManager().getRawImgList(0);
        if (!imageList || imageList.length === 0) throw new Error("No video data to save");

        // 1. 비디오 인코딩
        const videoConverter = new (MediabunnyImageListToVideo as any)();

        for (let index = 0; index < imageList.length; index++) {
            const frame = await cvValData.acquireVideoFrame(index);
            const img = frame?.image;
            if (!img) throw new Error('Video frame is unavailable');
            const canvas = document.createElement('canvas');
            canvas.width = img.width;
            canvas.height = img.height;
            try { canvas.getContext('2d')?.drawImage(img, 0, 0); } finally { frame?.release(); }

            const blob = await new Promise<Blob | null>(res =>
                canvas.toBlob(res, 'image/jpeg', 0.9)
            );

            if (blob) await videoConverter.addImage(0, blob);
        }

        const videoBlob = await videoConverter.export(cvValData.getVideoMetadata(0)?.fps || 30);

        if (!videoBlob) {
            throw new Error("Video encoding failed: videoBlob is undefined.");
        }

        videoConverter.postprocess();

        // 2. 분석 데이터 및 메타데이터 준비
        const analyses: { type: string; size: number }[] = [];
        const analysisBlobs: Blob[] = [];

        for (const [type, data] of cvValData.getDataStore().getEntries()) {
            const blob = await data.toBlob(true) as unknown as Blob; // 데이터만 포함
            analyses.push({ type, size: blob.size });
            analysisBlobs.push(blob);
        }

        const pipeline = savedPipeline === undefined ? undefined : new Blob([savedPipeline]);
        const header = {
            version: "1.0",
            videoMetadata: cvValData.getAllVideoMetadata(),
            videoSize: videoBlob.size,
            pipelineSize: pipeline?.size,
            analyses: analyses,
            events: cvValData.timelineEvents,
            hiddenEventFrames: cvValData.hiddenEventFrames,
            analysisTools: cvValData.getPluginResults(),
        };

        const headerBlob = new Blob([JSON.stringify(header)], { type: 'application/json' });
        const headerSize = new ArrayBuffer(4);
        new DataView(headerSize).setUint32(0, headerBlob.size, false);

        return new Blob([headerSize, headerBlob, videoBlob, ...analysisBlobs, ...(pipeline ? [pipeline] : [])], { type: 'application/cvval' });
    }

}

export function toCVValBlob(cvValData: CVValData, savedPipeline?: string): Promise<Blob> {
    return CVValFileHandler.toBlob(cvValData, savedPipeline);
}
