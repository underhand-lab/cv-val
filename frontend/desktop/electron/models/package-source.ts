import { createReadStream } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { open, type Entry, type ZipFile } from 'yauzl';

import { ENTRY_LIMIT, PACKAGE_LIMIT, validPath } from '../../../../backend/javascript/models/shared/validation';

export interface PackageFile {
    size: number;
    open(): Promise<Readable>;
}

class PackageEntries {
    readonly files = new Map<string, PackageFile>();
    private readonly directories = new Set<string>();
    private readonly explicit = new Set<string>();
    private size = 0;

    add(name: string, file?: PackageFile): void {
        if (!(validPath(name) || (!file && name === 'assets')) || (!file && name === 'manifest.json') ||
            this.explicit.has(name) || this.explicit.size >= ENTRY_LIMIT ||
            (file && this.directories.has(name)) || (!file && this.files.has(name))) {
            throw new Error(`Invalid or duplicate package entry: ${name}`);
        }
        this.explicit.add(name);
        const parents = name.split('/');
        parents.pop();
        while (parents.length) {
            const parent = parents.join('/');
            if (this.files.has(parent)) throw new Error(`Package path conflicts with a file: ${parent}`);
            this.directories.add(parent);
            parents.pop();
        }
        if (!file) {
            this.directories.add(name);
            return;
        }
        this.size += file.size;
        if (this.size > PACKAGE_LIMIT) throw new Error('Model package exceeds the size limit');
        this.files.set(name, file);
    }
}

export async function readFolder(source: string): Promise<Map<string, PackageFile>> {
    const entries = new PackageEntries();
    async function visit(folder: string, parent: string): Promise<void> {
        for (const name of await readdir(folder)) {
            const relative = parent ? `${parent}/${name}` : name;
            const path = join(folder, name);
            const stat = await lstat(path);
            if (stat.isDirectory()) {
                entries.add(relative);
                await visit(path, relative);
            } else if (stat.isFile()) {
                entries.add(relative, { size: stat.size, open: async () => createReadStream(path) });
            } else {
                throw new Error(`Unsupported package file: ${relative}`);
            }
        }
    }
    if (!(await lstat(source)).isDirectory()) throw new Error('Select a model package directory');
    await visit(source, '');
    return entries.files;
}

export async function readZip<T>(source: string, read: (files: Map<string, PackageFile>) => Promise<T>): Promise<T> {
    const stat = await lstat(source);
    if (!stat.isFile() || stat.size > PACKAGE_LIMIT) throw new Error('Invalid model ZIP size');
    const zip = await new Promise<ZipFile>((resolve, reject) => {
        open(source, { lazyEntries: true, autoClose: false, strictFileNames: true }, (error, archive) =>
            error ? reject(error) : resolve(archive));
    });
    const entries = new PackageEntries();
    try {
        await new Promise<void>((resolve, reject) => {
            zip.on('error', reject);
            zip.once('end', resolve);
            zip.on('entry', (entry: Entry) => {
                try {
                    const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
                    const directory = entry.fileName.endsWith('/');
                    if ((entry.generalPurposeBitFlag & 1) || ![0, 8].includes(entry.compressionMethod) ||
                        (mode !== 0 && mode !== (directory ? 0o040000 : 0o100000)) ||
                        (directory && entry.uncompressedSize !== 0)) {
                        throw new Error(`Unsupported ZIP entry: ${entry.fileName}`);
                    }
                    if (directory) entries.add(entry.fileName.slice(0, -1));
                    else entries.add(entry.fileName, {
                        size: entry.uncompressedSize,
                        open: () => new Promise((resolve, reject) =>
                            zip.openReadStream(entry, (error, stream) => error ? reject(error) : resolve(stream!))),
                    });
                    zip.readEntry();
                } catch (error) {
                    reject(error);
                }
            });
            zip.readEntry();
        });
        return await read(entries.files);
    } finally {
        zip.close();
    }
}
