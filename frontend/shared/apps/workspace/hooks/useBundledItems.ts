import { useState } from 'react';

type Kind = 'models' | 'modules' | 'plugins' | 'overlays';
const temporary = new Map<Kind, string[]>();
const key = (kind: Kind) => `cvval_disabled_bundled_${kind}`;

export function disabledBundledItems(kind: Kind): string[] {
    const current = temporary.get(kind);
    if (current) return current;
    try {
        const stored: unknown = JSON.parse(localStorage.getItem(key(kind)) ?? '[]');
        if (Array.isArray(stored)) return stored.filter((id): id is string => typeof id === 'string');
    } catch { /* Use defaults when preferences are unavailable. */ }
    return [];
}

export function useBundledItems(kind: Kind) {
    const [disabled, setDisabled] = useState(() => disabledBundledItems(kind));
    return {
        disabled,
        setEnabled(id: string, enabled: boolean) {
            const next = new Set(disabledBundledItems(kind));
            if (enabled) next.delete(id);
            else next.add(id);
            const items = [...next];
            try {
                localStorage.setItem(key(kind), JSON.stringify(items));
                temporary.delete(kind);
            } catch {
                temporary.set(kind, items);
            }
            setDisabled(items);
        },
    };
}
