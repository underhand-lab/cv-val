import type { InstalledPlugin } from '../../../../backend/javascript/models/shared/contract';

export const bundledPluginIds = [
    'pose-angle', 'pose-angle-velocity', 'pose-joint-velocity', 'pose-joint-height', 'pose-grf', 'ball-speed-angle', 'bat-bbox-series',
];

export function bundledPluginRoot() {
    return new URL(`${import.meta.env.BASE_URL}external/plugins/`, document.baseURI);
}

export function listBundledPlugins(): Promise<InstalledPlugin[]> {
    return Promise.all(bundledPluginIds.map(async id => {
        try {
            const response = await fetch(new URL(`${id}/plugin.json`, bundledPluginRoot()));
            const { label, version } = await response.json();
            return { id, name: id, label, version };
        } catch {
            return { id, name: id, label: id, version: '' };
        }
    }));
}
