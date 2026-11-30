import { useState, useCallback, useMemo } from 'react';

import type { IDetector } from '@cv-val/core/detector/detector.js';
import { CVValData } from '@cv-val/core/data/cvval-data.js';
import { Processor } from '@cv-val/gui/browser/processor.js';

export function useProcessor() {
    const [status, setStatus] = useState<string>("before-process");
    const [progress, setProgress] = useState({ current: 0, total: 0 });
    const [isProcessing, setIsProcessing] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const processor = useMemo(() => new Processor(), []);

    /**
     * 1단계: 비디오를 지정하여 CVValData에 이미지 리스트(프레임)를 추출 및 추가합니다.
     */
    const loadVideo = useCallback(async (
        videoList: FileList | Blob[],
        cvval: CVValData
    ): Promise<CVValData> => {
        setIsProcessing(true);
        setErrorMessage(null);
        try {
            processor.setting(null as any, {
                onState: (state) => setStatus(state),
                onProgress: (current, total) => setProgress({ current, total })
            });

            // 비디오 디코딩 및 프레임 추출 로직 수행
            await processor.loadVideo(videoList, cvval);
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
        try {
            processor.setting(detector, {
                onState: (state) => setStatus(state),
                onProgress: (current, total) => setProgress({ current, total })
            });

            await processor.runInference(type, cvval, data);
            setStatus("completed");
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
        work: (report: (current: number) => void) => Promise<unknown[]>,
        type: string,
        cvval: CVValData,
        data: any,
    ): Promise<CVValData> => {
        const images = cvval.getRawImgList(0);
        if (!images?.length) throw new Error("Load the source video before running analysis");
        setIsProcessing(true);
        setErrorMessage(null);
        setStatus("model-loading");
        setProgress({ current: 0, total: images.length });
        try {
            const results = await work(current => {
                setStatus("on-process");
                setProgress({ current, total: images.length });
            });
            if (results.length !== images.length) throw new Error("Analysis and playback frame counts differ");
            data.initialize([cvval.getVideoMetadata(0)]);
            results.forEach((result, index) => {
                const frame = result ?? { landmarks3d: null, landmarks2dList: [null], visibilityScoreList: [null] };
                data.addDataAt(0, images[index], frame);
            });
            cvval.set(type, data);
            setStatus("completed");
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
    }, []);

    const cancelProcessing = useCallback(() => {
        processor.cancel();
        setStatus("cancelled");
    }, [processor]);

    return { status, progress, isProcessing, errorMessage, loadVideo, runInference, runRemoteInference, cancelProcessing, reset };
}
