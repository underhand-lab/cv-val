import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';

const moduleId = 'virtual:cvval-model-manifests';
const resolvedId = '\0' + moduleId;

export function bundledModelManifests(publicDir: string, excludeHeavyOnBuild = false): Plugin {
    const root = path.join(publicDir, 'external/models/v3');
    let build = false;
    return {
        name: 'cvval-model-manifests',
        configResolved(config) {
            build = config.command === 'build';
        },
        resolveId(id) {
            if (id === moduleId) return resolvedId;
        },
        async load(id) {
            if (id !== resolvedId) return;
            const entries = await readdir(root, { withFileTypes: true });
            const dirs = entries.filter(entry => entry.isDirectory()).map(entry => entry.name)
                .filter(name => !build || !excludeHeavyOnBuild || name !== 'mediapipe-pose-heavy').sort();
            const manifests = await Promise.all(dirs.map(async name => {
                const file = path.join(root, name, 'manifest.json');
                if (build) this.addWatchFile(file);
                return [name, await readFile(file, 'utf8')];
            }));
            return `export default ${JSON.stringify(Object.fromEntries(manifests))};`;
        },
    };
}
