import type { PipelineResult } from '@backend/pipeline/result';
import type { CoreAnalysisResult } from '@shared/video-core';
import { useState, useCallback, useMemo } from 'react';

import type { IDetector } from '@backend/cv-val/core/detector/detector.js';
import { CVValData } from '@backend/cv-val/core/data/cvval-data.js';
import { Processor } from '@cv-val-ui/gui/browser/processor.js';

export function useProcessor() {
    const [status, setStatus] = useState<string>("before-process");
    const [progress, setProgress] = useState({ current: 0, total: 0 });
    const [isProcessing, setIsProcessing] = useState(false);
    const [provider, setProvider] = useState<string | undefined>();
    const [videoDetails, setVideoDetails] = useState<{ backend?: string; device?: string; output?: string; cacheDisabled?: boolean }>();
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const processor = useMemo(() => new Processor(), []);

    function finishAnalysis(type: string, total: number, data: any) {
        setProgress({ current: total, total });
        const foundPose = type !== "pose" || data.getLandmarks2dList(0).some(Boolean);
        setStatus(foundPose ? "completed" : "completed-no-pose");
    }

    /**
     * 1단계: 비디오를 지정하여 CVValData에 이미지 리스트(프레임)를 추출 및 추가합니다.
     */
    const loadVideo = useCallback(async (
        videoList: FileList | Blob[],
        cvval: CVValData,
        loadCoreVideo?: () => Promise<void>,
    ): Promise<CVValData> => {
        setIsProcessing(true);
        setErrorMessage(null);
        setProvider(undefined);
        setVideoDetails(undefined);
        try {
            processor.setting(null as any, {
                onState: (state) => setStatus(state),
                onProgress: (current, total) => setProgress({ current, total })
            });

            // 비디오 디코딩 및 프레임 추출 로직 수행
            if (loadCoreVideo) {
                setStatus("video-loading");
                await loadCoreVideo();
            } else {
                await processor.loadVideo(videoList, cvval);
            }
            const metadata = cvval.getVideoMetadata(0);
            setVideoDetails({ backend: typeof metadata?.backend === 'string' ? metadata.backend : undefined,
                device: typeof metadata?.decodingDevice === 'string' ? metadata.decodingDevice : undefined,
                output: typeof metadata?.decodingOutput === 'string' ? metadata.decodingOutput : undefined,
                cacheDisabled: metadata?.cacheDisabled === true });
            setStatus("video-loaded");
            // React의 상태 변경 감지를 위해 객체 참조를 새로 생성하여 반환합니다.
            return Object.assign(Object.create(Object.getPrototypeOf(cvval)), cvval);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            setStatus(message === "Processing cancelled" ? "cancelled" : "error");
            setErrorMessage(message === "Processing cancelled" ? null : message);
            throw error;
        } finally {
            setIsProcessing(false);
        }
    }, [processor]);

    /**
     * 2단계: 이미 로드된 CVValData의 이미지 리스트를 기반으로 디텍터를 실행합니다.
     */
    const runInference = useCallback(async (
        detector: IDetector,
        type: string,
        cvval: CVValData,
        data: any
    ): Promise<CVValData> => {
        setIsProcessing(true);
        setErrorMessage(null);
        setProvider(undefined);
        try {
            processor.setting(detector, {
                onState: (state) => setStatus(state),
                onProgress: (current, total) => setProgress({ current, total })
            });

            await processor.runInference(type, cvval, data);
            finishAnalysis(type, cvval.getFrameCnt(), data);
            // React의 상태 변경 감지를 위해 객체 참조를 새로 생성하여 반환합니다.
            return Object.assign(Object.create(Object.getPrototypeOf(cvval)), cvval);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            setStatus(message === "Processing cancelled" ? "cancelled" : "error");
            setErrorMessage(message === "Processing cancelled" ? null : message);
            throw error;
        } finally {
            setIsProcessing(false);
        }
    }, [processor]);

    const runRemoteInference = useCallback(async (
        work: (report: (current: number, provider?: string) => void, reportSaving: (count: number) => void) => Promise<CoreAnalysisResult>,
        type: string,
        cvval: CVValData,
        data: any,
        applyPipeline?: (result: PipelineResult) => CVValData,
    ): Promise<CVValData> => {
        const images = cvval.getRawImgList(0);
        if (!images?.length) throw new Error("Load the source video before running analysis");
        setIsProcessing(true);
        setErrorMessage(null);
        setProvider(undefined);
        setStatus("video-loading");
        setProgress({ current: 0, total: images.length });
        try {
            const results = await work((current, activeProvider) => {
                if (activeProvider) setProvider(activeProvider);
                const metadata = cvval.getVideoMetadata(0);
                setVideoDetails({ backend: typeof metadata?.backend === 'string' ? metadata.backend : undefined,
                    device: typeof metadata?.decodingDevice === 'string' ? metadata.decodingDevice : undefined,
                    output: typeof metadata?.decodingOutput === 'string' ? metadata.decodingOutput : undefined,
                cacheDisabled: metadata?.cacheDisabled === true });
                setStatus(current === 0 ? "model-loading" : "on-process");
                setProgress({ current, total: Math.max(current, images.length) });
            }, count => {
                setStatus('video-saving-frames');
                setProgress({ current: count, total: 0 });
            });
            if (results.pipeline && applyPipeline) {
                const analyzed = applyPipeline(results.pipeline);
                analyzed.setPluginResults(results.analysisTools ?? results.pipeline.analysisTools ?? {});
                finishAnalysis('pipeline', results.pipeline.frames.length, undefined);
                return analyzed;
            }
            const metadata = cvval.getVideoMetadata(0);
            if (images.length !== results.results.length) throw new Error('Incomplete video session analysis');
            const aligned = results.results;
            const emptyFrame = type === 'pose'
                ? { landmarks3d: null, landmarks2dList: [null], visibilityScoreList: [null] }
                : [];
            data.initialize([metadata]);
            aligned.forEach((result, index) => {
                const frame = result ?? emptyFrame;
                data.addDataAt(0, images[index], frame);
            });
            cvval.set(type, data);
            finishAnalysis(type, aligned.length, data);
            return Object.assign(Object.create(Object.getPrototypeOf(cvval)), cvval);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const cancelled = message.includes("Processing cancelled");
            setStatus(cancelled ? "cancelled" : "error");
            setErrorMessage(cancelled ? null : message);
            if (cancelled) throw new Error("Processing cancelled");
            throw error;
        } finally {
            setIsProcessing(false);
        }
    }, []);

    const reset = useCallback(() => {
        setStatus("before-process");
        setProgress({ current: 0, total: 0 });
        setIsProcessing(false);
        setErrorMessage(null);
        setProvider(undefined);
    }, []);

    const cancelProcessing = useCallback(() => {
        processor.cancel();
        setStatus("cancelled");
    }, [processor]);

    return { status, progress, provider, videoDetails, isProcessing, errorMessage, loadVideo, runInference, runRemoteInference, cancelProcessing, reset };
}
