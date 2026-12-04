export function modelAssetUrl(asset: string): string {
    const root = import.meta.env.VITE_WEB_MODEL_BASE_URL?.trim().replace(/\/+$/, '');
    if (import.meta.env.PROD && import.meta.env.MODE === 'web' && root) {
        return `${root}/${asset}`;
    }
    return `./external/models/${asset}`;
}
