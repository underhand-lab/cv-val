import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { vars } from '@shared/bridges/UIBridge';
import PoloIcon from './PoloIcon';
import type { CVValData } from '@backend/cv-val/core/data/cvval-data';

interface Props {
    data: CVValData;
    index: number;
    playing: boolean;
    speed: {
        rate: number;
        canSlowDown: boolean;
        canSpeedUp: boolean;
        slower(): void;
        faster(): void;
        reset(): void;
    };
    onPrevious(): void;
    onTogglePlay(): void;
    onNext(): void;
    onSeek(index: number): void;
}

function formatTime(seconds?: number) {
    if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '—';
    const wholeSeconds = Math.floor(seconds);
    const minutes = Math.floor(wholeSeconds / 60);
    const secondPart = String(wholeSeconds % 60).padStart(2, '0');
    if (minutes < 60) return `${minutes}:${secondPart}`;
    return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${secondPart}`;
}

export default function PoloPlayback({ data, index, playing, speed, onPrevious, onTogglePlay, onNext, onSeek }: Props) {
    const { t } = useTranslation();
    const [showFrame, setShowFrame] = useState(true);
    const [timing, setTiming] = useState<{ reader: CVValData['readFrameTime']; index: number; seconds: number }>();
    const frameCount = data.getFrameCnt();
    const metadata = data.getVideoMetadata(0);
    const reader = data.readFrameTime;

    useEffect(() => {
        if (showFrame || !reader || !frameCount) return;
        let current = true;
        void reader(index).then(seconds => {
            if (current && Number.isFinite(seconds) && seconds >= 0) setTiming({ reader, index, seconds });
        }).catch(() => { /* Use metadata when a frame timestamp is unavailable. */ });
        return () => { current = false; };
    }, [frameCount, index, reader, showFrame]);

    const fps = metadata?.fps;
    const elapsed = timing && timing.reader === reader && timing.index === index ? timing.seconds
        : fps && fps > 0 ? index / fps : undefined;
    const duration = metadata?.duration && metadata.duration > 0 ? metadata.duration : undefined;
    const info = !frameCount ? '— / —' : showFrame
        ? `${index + 1} / ${frameCount}`
        : `${formatTime(elapsed)} / ${formatTime(duration)}`;
    const infoLabel = t(showFrame ? 'playback.frameInfo' : 'playback.timeInfo');

    return (
        <div className="playback-controls" role="region" aria-label={t('playback.controls')}
            style={{ '--polo-track-color': vars.sliderTrack, '--polo-thumb-border': vars.box,
            } as React.CSSProperties}>
            <div className="polo-playback-track">
                <input type="range" aria-label={t('playback.seek')} min={0} max={Math.max(0, frameCount - 1)} step={1}
                    value={index} disabled={frameCount < 2} onChange={event => onSeek(event.currentTarget.valueAsNumber)}
                    style={{ '--played': `${frameCount > 1 ? index / (frameCount - 1) * 100 : 0}%` } as React.CSSProperties} />
            </div>
            <div className="polo-playback-actions">
                <button type="button" className="polo-playback-info" aria-label={`${infoLabel}: ${info}. ${t(showFrame ? 'playback.showTime' : 'playback.showFrame')}`}
                    onClick={() => setShowFrame(value => !value)}>
                    {info}
                </button>
                <div className="polo-playback-frames">
                    <button type="button" className="polo-playback-icon" aria-label={t('playback.previous')} disabled={!frameCount} onClick={onPrevious}><PoloIcon name="previous" /></button>
                    <button type="button" className="polo-playback-icon" aria-label={t(playing ? 'playback.pause' : 'playback.play')} disabled={!frameCount} onClick={onTogglePlay}><PoloIcon name={playing ? "pause" : "play"} /></button>
                    <button type="button" className="polo-playback-icon" aria-label={t('playback.next')} disabled={!frameCount} onClick={onNext}><PoloIcon name="next" /></button>
                </div>
                <div className="polo-playback-speed">
                    <button type="button" className="polo-playback-icon" aria-label={t('playback.slower')} disabled={!speed.canSlowDown} onClick={speed.slower}>−</button>
                    <button type="button" className="polo-playback-rate" title={t('playback.resetSpeed')}
                        aria-label={t('playback.speedValue', { rate: speed.rate })} onClick={speed.reset}>{speed.rate}×</button>
                    <button type="button" className="polo-playback-icon" aria-label={t('playback.faster')} disabled={!speed.canSpeedUp} onClick={speed.faster}>+</button>
                </div>
            </div>
        </div>
    );
}
