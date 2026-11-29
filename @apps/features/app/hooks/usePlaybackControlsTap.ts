import { useRef, useState, type PointerEvent } from 'react';

const editableSelector = 'input, select, textarea, [contenteditable]:not([contenteditable="false"])';
const popupSelector = '[data-workspace-popup]';
const interactiveSelector = [
    'button', 'a', 'label', 'summary', editableSelector, '[draggable="true"]',
    '[data-input-trigger]', popupSelector,
    '[role="button"]', '[role="slider"]', '[role="separator"]', '[data-playback-controls]',
].join(',');

const maxDuration = 300;
const maxDistance = 8;

function isInteractive(target: EventTarget | null) {
    return target instanceof Element && !!target.closest(interactiveSelector);
}

export function usePlaybackControlsTap(enabled: boolean) {
    const [controlsVisible, setControlsVisible] = useState(true);
    const tap = useRef<{ id: number; x: number; y: number; time: number } | null>(null);

    const cancel = () => { tap.current = null; };
    const moved = (event: PointerEvent) => {
        const start = tap.current;
        return !!start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > maxDistance;
    };

    return {
        controlsVisible,
        playbackTapHandlers: {
            onPointerDownCapture(event: PointerEvent<HTMLElement>) {
                cancel();
                const { currentTarget, target } = event;
                if (!enabled || !event.isPrimary || event.button !== 0 ||
                    !(target instanceof Node) || !currentTarget.contains(target) || isInteractive(target)) return;

                // Check before the pointer dismisses the popup or blurs a field.
                const { ownerDocument } = currentTarget;
                if (ownerDocument.activeElement?.matches(editableSelector) ||
                    ownerDocument.querySelector(popupSelector)) return;

                tap.current = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp };
            },
            onPointerMoveCapture(event: PointerEvent) {
                if (tap.current?.id === event.pointerId && moved(event)) cancel();
            },
            onPointerUpCapture(event: PointerEvent<HTMLElement>) {
                const start = tap.current;
                if (!start || start.id !== event.pointerId) return;
                const { currentTarget, target } = event;
                const isTap = enabled && !currentTarget.ownerDocument.querySelector(popupSelector) &&
                    target instanceof Node && currentTarget.contains(target) && !moved(event) && !isInteractive(target) &&
                    event.timeStamp - start.time <= maxDuration;
                cancel();
                if (isTap) setControlsVisible(visible => !visible);
            },
            onPointerCancelCapture: cancel,
            onDragStartCapture: cancel,
        },
    };
}
