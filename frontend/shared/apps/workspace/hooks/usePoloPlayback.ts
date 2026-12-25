import { useEffect, useRef, useState } from 'react';
import { FramePlayer } from '../playback/frame-player';
import type { AppLogic } from './useAppLogic';

const playbackRates = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const normalRateIndex = playbackRates.indexOf(1);

export function usePoloPlayback({ processedData, pipelineResult, currentIdx, setCurrentIdx }: AppLogic) {
    const [playing, setPlaying] = useState(false);
    const [rateIndex, setRateIndex] = useState(normalRateIndex);
    const rate = playbackRates[rateIndex];
    const currentIdxRef = useRef(currentIdx);
    const dataRef = useRef(processedData);
    const playerRef = useRef<FramePlayer | undefined>(undefined);
    useEffect(() => { dataRef.current = processedData; }, [processedData]);
    useEffect(() => {
        currentIdxRef.current = currentIdx;
        playerRef.current?.moved(currentIdx);
    }, [currentIdx]);

    const frames = processedData.getRawImgList(0);
    const metadata = processedData.getVideoMetadata(0);
    const frameCount = pipelineResult?.frames.length ?? processedData.getFrameCnt();
    useEffect(() => {
        if (!playing || !frames?.length) return;
        const player = playerRef.current = new FramePlayer({
            index: currentIdxRef.current,
            rate: (metadata?.fps || 30) * rate,
            frameCount: () => frames.length,
            growing: () => !!metadata?.decoding,
            acquire: (index, signal) => dataRef.current.acquireVideoFrame(index, signal),
            show: setCurrentIdx,
            ended: () => setPlaying(false),
        });
        let request = requestAnimationFrame(function tick(now) {
            request = requestAnimationFrame(tick);
            player.tick(now);
        });
        return () => {
            cancelAnimationFrame(request);
            player.stop();
            playerRef.current = undefined;
        };
    }, [playing, frames, metadata, rate, setCurrentIdx]);

    const seek = (index: number) => {
        setPlaying(false);
        setCurrentIdx(index);
    };

    return {
        frameCount,
        playing,
        speed: {
            rate,
            canSlowDown: rateIndex > 0,
            canSpeedUp: rateIndex < playbackRates.length - 1,
            slower: () => setRateIndex(index => Math.max(0, index - 1)),
            faster: () => setRateIndex(index => Math.min(playbackRates.length - 1, index + 1)),
            reset: () => setRateIndex(normalRateIndex),
        },
        seek,
        toggle() {
            if (!frames?.length) return;
            if (!playing && currentIdx >= frameCount - 1 && !metadata?.decoding) setCurrentIdx(0);
            setPlaying(!playing);
        },
        previous() {
            if (frameCount) seek(Math.max(0, currentIdx - 1));
        },
        next() {
            if (frameCount) seek(Math.min(frameCount - 1, currentIdx + 1));
        },
    };
}
