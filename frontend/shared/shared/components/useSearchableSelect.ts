import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

export interface Option {
    label: string;
    value: string;
}

export interface SelectSection {
    label?: string;
    options: readonly Option[];
}

export interface SearchableSelectHandle {
    open(query?: string): void;
}

interface SearchSession {
    query: string | null;
    activeIndex: number;
}

const emptySearch: SearchSession = { query: null, activeIndex: 0 };

export function useSearchableSelect(onDismiss?: () => void) {
    const [session, setSession] = useState<SearchSession | null>(null);
    const formRef = useRef<HTMLFormElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const resultsRef = useRef<HTMLDivElement>(null);
    const open = session !== null;

    const close = useCallback(() => {
        const results = resultsRef.current;
        if (results && typeof results.hidePopover === 'function' && results.matches(':popover-open')) {
            results.hidePopover();
        }
        setSession(null);
    }, []);

    const dismiss = useCallback(() => {
        close();
        onDismiss?.();
    }, [close, onDismiss]);

    const contains = useCallback((target: EventTarget | null) =>
        target instanceof Node && (formRef.current?.contains(target) || resultsRef.current?.contains(target)), []);

    useLayoutEffect(() => {
        const owner = formRef.current?.ownerDocument;
        if (!open || !owner) return;
        const onOutsidePress = (event: PointerEvent) => {
            if (contains(event.target)) return;
            flushSync(dismiss);
            if (owner.activeElement === inputRef.current) inputRef.current?.blur();
        };
        owner.addEventListener('pointerdown', onOutsidePress, true);
        owner.defaultView?.addEventListener('blur', dismiss);
        return () => {
            owner.removeEventListener('pointerdown', onOutsidePress, true);
            owner.defaultView?.removeEventListener('blur', dismiss);
        };
    }, [contains, dismiss, open]);

    return {
        formRef, inputRef, resultsRef, open, close, dismiss, contains, setSession,
        ...(session ?? emptySearch),
        openSearch: () => setSession(current => current ?? emptySearch),
    };
}
