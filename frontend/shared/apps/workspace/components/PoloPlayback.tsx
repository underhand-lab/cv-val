import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { vars } from '@shared/bridges/UIBridge';
import { collectTimelineMarkers } from '@backend/cv-val/core/data/timeline-event';
import PoloIcon from './PoloIcon';
import PoloMarkerMemo from './PoloMarkerMemo';
import './PoloPlaybackMarkers.css';
import type { CVValData } from '@backend/cv-val/core/data/cvval-data';

interface Props {
    data: CVValData;
    index: number;
    frameCount: number;
    editingEventsDisabled: boolean;
    onAddEvent(frame: number, name: string): void;
    onRemoveEvent(frame: number): void;
    onSaveMemo(frame: number, memo: string): void;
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

export default function PoloPlayback({ data, index, playing, speed, onPrevious, onTogglePlay, onNext, onSeek, frameCount, editingEventsDisabled, onAddEvent, onRemoveEvent, onSaveMemo }: Props) {
    const { t } = useTranslation();
    const [showFrame, setShowFrame] = useState(true);
    const [timing, setTiming] = useState<{ reader: CVValData['readFrameTime']; index: number; seconds: number }>();
    const [selection, setSelection] = useState<{ frame: number; store: ReturnType<CVValData['getDataStore']> }>();
    const [preview, setPreview] = useState<{ frame: number; store: ReturnType<CVValData['getDataStore']> }>();
    const hoverExit = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const trigger = useRef<HTMLButtonElement>(null);
    const slider = useRef<HTMLInputElement>(null);
    const markers = useMemo(() => collectTimelineMarkers(
        data.getPluginResults(), data.timelineEvents, data.hiddenEventFrames,
    ), [data]);
    const positionedMarkers = useMemo(() => [...markers]
        .filter(([frame]) => frame < frameCount)
        .sort(([a], [b]) => a - b), [markers, frameCount]);
    const store = data.getDataStore();
    const selected = selection?.frame === index && selection.store === store && markers.has(index);
    const previewFrame = preview?.store === store && markers.has(preview.frame) ? preview.frame : undefined;
    const shownFrame = previewFrame ?? (selected ? index : undefined);
    const stopPreview = () => {
        clearTimeout(hoverExit.current);
        setPreview(undefined);
    };
    const showPreview = (frame: number) => {
        clearTimeout(hoverExit.current);
        setPreview(selected && frame === index ? undefined : { frame, store });
    };
    const schedulePreviewExit = () => {
        clearTimeout(hoverExit.current);
        hoverExit.current = setTimeout(() => setPreview(undefined), 100);
    };
    useEffect(() => () => clearTimeout(hoverExit.current), []);

    const activateMemo = (frame: number, button: HTMLButtonElement) => {
        stopPreview();
        trigger.current = button;
        setSelection({ frame, store });
        onSeek(frame);
    };
    const dismissMemo = () => {
        stopPreview();
        setSelection(undefined);
    };
    const closeMemo = (restoreTrigger: boolean) => {
        dismissMemo();
        (restoreTrigger ? trigger.current : slider.current)?.focus();
    };
    const seekFromControl = (frame: number) => {
        dismissMemo();
        onSeek(frame);
    };
    const frameStep = frameCount > 1 ? 100 / (frameCount - 1) : 0;
    const currentPosition = index * frameStep;
    const canAddMarker = index >= 0 && index < frameCount &&
        !editingEventsDisabled && !markers.has(index);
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
                <div className="polo-playback-markers">
                    {canAddMarker && <button type="button" className="polo-marker-add-current"
                        style={{ left: `${currentPosition}%` }}
                        onClick={() => {
                            dismissMemo();
                            onAddEvent(index, t('playback.manualEvent', { frame: index + 1 }));
                            onSeek(index);
                        }} title={t('playback.addEvent')} aria-label={t('playback.addEvent')}>+</button>}
                    {positionedMarkers.map(([frame, memo]) => {
                        const label = memo.replaceAll('\n', ' · ');
                        const editing = selected && frame === index;
                        const visible = frame === shownFrame;
                        const position = frame * frameStep;
                        const hitStart = Math.max(0, position - frameStep / 2);
                        const hitEnd = frameStep ? Math.min(100, position + frameStep / 2) : 100;
                        const markerOffset = (position - hitStart) / (hitEnd - hitStart) * 100;
                        return <Fragment key={frame}>
                            <button type="button" className="polo-playback-marker"
                                style={{
                                    left: `${hitStart}%`,
                                    width: `${hitEnd - hitStart}%`,
                                    '--marker-offset': `${markerOffset}%`,
                                } as React.CSSProperties}
                                aria-label={t('playback.eventAtFrame', { name: label, frame: frame + 1 })}
                                aria-expanded={editing && visible}
                                data-note-visible={visible || undefined}
                                onPointerEnter={event => {
                                    if (event.pointerType !== 'touch') showPreview(frame);
                                }}
                                onPointerLeave={() => { if (frame === previewFrame) schedulePreviewExit(); }}
                                onFocus={() => showPreview(frame)}
                                onBlur={() => { if (frame === previewFrame) schedulePreviewExit(); }}
                                onClick={event => {
                                    if (editing) {
                                        dismissMemo();
                                        if (event.detail !== 0) setPreview({ frame, store });
                                    } else activateMemo(frame, event.currentTarget);
                                }} />
                            {(editing || visible) && <PoloMarkerMemo trigger={editing ? trigger.current : null}
                                savedMemo={memo} position={position} editing={editing} hidden={!visible}
                                disabled={editingEventsDisabled} onSave={value => onSaveMemo(frame, value)}
                                onClose={() => closeMemo(true)} onDismiss={dismissMemo} onRemove={() => {
                                    onRemoveEvent(frame);
                                    closeMemo(false);
                                }} />}
                        </Fragment>;
                    })}
                </div>
                <input type="range" ref={slider} aria-label={t('playback.seek')} min={0} max={Math.max(0, frameCount - 1)} step={1}
                    value={index} disabled={frameCount < 2} onChange={event => seekFromControl(event.currentTarget.valueAsNumber)}
                    style={{ '--played': `${currentPosition}%` } as React.CSSProperties} />
            </div>
            <div className="polo-playback-actions">
                <div className="polo-playback-position">
                    <button type="button" className="polo-playback-info" aria-label={`${infoLabel}: ${info}. ${t(showFrame ? 'playback.showTime' : 'playback.showFrame')}`}
                        onClick={() => setShowFrame(value => !value)}>
                        {info}
                    </button>
                </div>
                <div className="polo-playback-frames">
                    <button type="button" className="polo-playback-icon" aria-label={t('playback.previous')} disabled={!frameCount} onClick={() => { dismissMemo(); onPrevious(); }}><PoloIcon name="previous" /></button>
                    <button type="button" className="polo-playback-icon" aria-label={t(playing ? 'playback.pause' : 'playback.play')} disabled={!data.getFrameCnt()} onClick={() => { dismissMemo(); onTogglePlay(); }}><PoloIcon name={playing ? "pause" : "play"} /></button>
                    <button type="button" className="polo-playback-icon" aria-label={t('playback.next')} disabled={!frameCount} onClick={() => { dismissMemo(); onNext(); }}><PoloIcon name="next" /></button>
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
