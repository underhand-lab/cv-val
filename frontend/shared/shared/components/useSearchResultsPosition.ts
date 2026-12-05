import { useLayoutEffect, useState, type RefObject } from 'react';

interface Position {
    root: HTMLElement;
    left: number;
    top?: number;
    bottom?: number;
    width: number;
    maxHeight: number;
    fontFamily: string;
}

export function useSearchResultsPosition(inputRef: RefObject<HTMLInputElement | null>, open: boolean) {
    const [position, setPosition] = useState<Position>();

    useLayoutEffect(() => {
        const input = inputRef.current;
        const view = input?.ownerDocument.defaultView;
        if (!open || !input || !view) return;

        const viewport = view.visualViewport;
        const update = () => {
            const rect = input.getBoundingClientRect();
            const viewportTop = viewport?.offsetTop ?? 0;
            const viewportBottom = viewportTop + (viewport?.height ?? view.innerHeight);
            const below = viewportBottom - rect.bottom;
            const above = rect.top - viewportTop;
            const flip = below < 160 && above > below;
            const next = {
                root: input.ownerDocument.body,
                left: rect.left,
                top: flip ? undefined : rect.bottom + 4,
                bottom: flip ? view.innerHeight - rect.top + 4 : undefined,
                width: rect.width,
                maxHeight: Math.max(0, Math.min(view.innerHeight / 2, 256, (flip ? above : below) - 8)),
                fontFamily: view.getComputedStyle(input).fontFamily,
            };
            setPosition(current =>
                current?.root === next.root && current.left === next.left && current.top === next.top &&
                current.bottom === next.bottom && current.width === next.width &&
                current.maxHeight === next.maxHeight && current.fontFamily === next.fontFamily ? current : next);
        };
        const observer = new ResizeObserver(update);
        observer.observe(input);
        observer.observe(input.ownerDocument.body);
        view.addEventListener('resize', update);
        view.addEventListener('scroll', update, true);
        viewport?.addEventListener('resize', update);
        viewport?.addEventListener('scroll', update);
        update();
        return () => {
            observer.disconnect();
            view.removeEventListener('resize', update);
            view.removeEventListener('scroll', update, true);
            viewport?.removeEventListener('resize', update);
            viewport?.removeEventListener('scroll', update);
        };
    }, [inputRef, open]);

    return position;
}
