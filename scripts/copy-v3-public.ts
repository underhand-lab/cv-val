import path from 'node:path';
import { cpSync } from 'node:fs';
import type { Plugin } from 'vite';

export function copyV3Public(publicDir: string, modelPolicy: 'all' | 'lite' | 'remote', excludeHeavy = false): Plugin {
    const models = path.join(publicDir, 'external/models');
    const v3 = path.join(models, 'v3');
    const lite = path.join(v3, 'mediapipe-pose-lite');
    const heavy = path.join(v3, 'mediapipe-pose-heavy');
    return {
        name: 'copy-v3-public',
        apply: 'build',
        writeBundle({ dir }) {
            if (!dir) throw new Error('Missing build output directory');
            cpSync(publicDir, dir, {
                recursive: true,
                filter(source) {
                    if (source === models || !source.startsWith(models + path.sep)) return true;
                    if (modelPolicy === 'remote') return false;
                    if (source === v3) return true;
                    if (excludeHeavy && (source === heavy || source.startsWith(heavy + path.sep))) return false;
                    if (modelPolicy === 'lite') return source === lite || source.startsWith(lite + path.sep);
                    return source.startsWith(v3 + path.sep);
                },
            });
        },
    };
}
