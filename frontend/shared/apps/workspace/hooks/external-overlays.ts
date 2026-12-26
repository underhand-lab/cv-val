import { validateOverlayDefinition, type OverlayDefinition } from '@modules/video/external/definition';

const storageKey = 'cvval_external_overlays';

export function readExternalOverlays(): OverlayDefinition[] {
    let stored: unknown;
    try {
        stored = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    } catch { return []; }
    if (!Array.isArray(stored)) return [];
    return stored.flatMap(item => {
        try {
            return [validateOverlayDefinition(item)];
        } catch (error) {
            console.warn('Ignored an invalid stored overlay', error);
            return [];
        }
    });
}

export function writeExternalOverlays(definitions: readonly OverlayDefinition[]) {
    localStorage.setItem(storageKey, JSON.stringify(definitions));
}
