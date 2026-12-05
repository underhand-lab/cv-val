import { createHash, randomUUID } from 'node:crypto';
import { link, lstat, mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { readBundledEngineIndex, BUNDLED_ENGINE_INDEX } from '../../../../backend/javascript/models/shared/wasm/bundled';
import { join } from 'node:path';
import type { PackageManifest } from '../../../../backend/javascript/models/shared/contract';

function engines(manifest: PackageManifest) {
    if (manifest.schemaVersion !== 2 || !manifest.engine) return [];
    const { cpu, gpu } = manifest.engine;
    return manifest.files.filter(file => file.path === cpu || file.path === gpu?.path);
}

async function linkBundledEngine(bundle: string, candidate: string, sha256: string, size: number) {
    const file = join(bundle, 'v2', 'engines', sha256 + '.wasm');
    try {
        await link(file, candidate);
    } catch {
        return false;
    }
    try {
        const info = await lstat(candidate);
        if (info.isFile() && info.size === size) {
            const hash = createHash('sha256');
            for await (const chunk of createReadStream(candidate)) hash.update(chunk);
            if (hash.digest('hex') === sha256) return true;
        }
    } catch {
        // Fall back to the engine already validated in the staged package.
    }
    await rm(candidate, { force: true });
    return false;
}

export async function shareEngineFiles(root: string, directory: string, manifest: PackageManifest, bundle?: string) {
    const files = engines(manifest);
    if (!files.length) return;
    const bundled = bundle ? await readFile(join(bundle, BUNDLED_ENGINE_INDEX), 'utf8')
        .then(readBundledEngineIndex).catch(() => undefined) : undefined;
    for (const { path, sha256, size } of files) {
        const sharedDirectory = join(root, 'engines');
        const source = join(directory, path);
        if (bundle && bundled?.has(sha256)) {
            const candidate = join(directory, randomUUID());
            if (await linkBundledEngine(bundle, candidate, sha256, size)) {
                await rename(candidate, source);
                continue;
            }
        }
        await mkdir(sharedDirectory, { recursive: true });
        const shared = join(sharedDirectory, sha256);
        try {
            await link(source, shared);
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
            const temporary = join(directory, randomUUID());
            await link(shared, temporary);
            await rename(temporary, source);
        }
    }
}

export async function collectEngineFiles(root: string, manifest: PackageManifest) {
    for (const { sha256 } of engines(manifest)) {
        const path = join(root, 'engines', sha256);
        const info = await stat(path).catch(error => {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        });
        if (info?.nlink === 1) await rm(path, { force: true });
    }
}
