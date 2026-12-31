import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

export function appIcon(): Plugin {
    const fileName = 'icons/cv-val.png';
    return {
        name: 'app-icon',
        apply: 'build',
        buildStart() {
            const sourcePath = path.resolve(fileName);
            this.addWatchFile(sourcePath);
            this.emitFile({ type: 'asset', fileName, source: readFileSync(sourcePath) });
        },
    };
}
