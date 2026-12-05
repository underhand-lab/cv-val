import { readPackageManifest } from '../../../../../backend/javascript/models/shared/package-manifest';
import { BlobReader, ZipReader, type FileEntry } from '@zip.js/zip.js';
import { ENTRY_LIMIT, MANIFEST_LIMIT, PACKAGE_LIMIT, validPath } from '../../../../../backend/javascript/models/shared/validation';
import type { PackageManifest } from '../../../../../backend/javascript/models/shared/contract';

type Writer = (bytes: ReadableStream<Uint8Array<ArrayBuffer>>) => Promise<void>;
export type PackageSource = (file: PackageManifest['files'][number], write: Writer) => Promise<void>;

async function streamEntry(entry: FileEntry, consume: Writer, signal?: AbortSignal): Promise<void> {
    const stream = new TransformStream<Uint8Array<ArrayBuffer>>();
    const abort = new AbortController();
    const cancel = () => abort.abort();
    if (signal?.aborted) cancel();
    signal?.addEventListener('abort', cancel, { once: true });
    const read = entry.getData(stream.writable, {
        checkSignature: true, useWebWorkers: false, signal: abort.signal,
    });
    try {
        await Promise.all([read, consume(stream.readable)]);
    } catch (error) {
        abort.abort();
        await stream.writable.abort(error).catch(() => {});
        throw error;
    } finally {
        signal?.removeEventListener('abort', cancel);
    }
}

export async function withModelZip<T>(
    blob: Blob, run: (manifest: PackageManifest, source: PackageSource) => Promise<T>, signal?: AbortSignal,
): Promise<T> {
    if (signal?.aborted) throw new Error('Model transfer cancelled');
    if (blob.size > PACKAGE_LIMIT) throw new Error('Invalid model ZIP size');
    const zip = new ZipReader(new BlobReader(blob));
    try {
        const files = new Map<string, FileEntry>();
        const directories = new Set<string>();
        const seen = new Set<string>();
        let size = 0;
        for await (const entry of zip.getEntriesGenerator()) {
            if (signal?.aborted) throw new Error('Model transfer cancelled');
            const name = entry.directory ? entry.filename.replace(/\/$/, '') : entry.filename;
            const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
            if (seen.size >= ENTRY_LIMIT || seen.has(name) || entry.encrypted || entry.symlink ||
                (mode !== 0 && mode !== (entry.directory ? 0o040000 : 0o100000)) ||
                (!validPath(name) && !(entry.directory && name === 'assets')) ||
                ![0, 8].includes(entry.compressionMethod) ||
                (entry.directory && (entry.uncompressedSize !== 0 || name === 'manifest.json'))) {
                throw new Error(`Invalid or duplicate ZIP entry: ${name}`);
            }
            seen.add(name);
            if (entry.directory) directories.add(name);
            else files.set(name, entry);
            size += entry.uncompressedSize;
            if (size > PACKAGE_LIMIT) throw new Error('Model package exceeds the size limit');
        }
        for (const name of seen) {
            const parts = name.split('/');
            parts.pop();
            while (parts.length) {
                if (files.has(parts.join('/'))) throw new Error('Model package file path conflict');
                parts.pop();
            }
            if (files.has(name) && directories.has(name)) throw new Error('Model package file path conflict');
        }
        const entry = files.get('manifest.json');
        if (!entry || entry.uncompressedSize > MANIFEST_LIMIT) throw new Error('Missing or oversized model manifest');
        let text = '';
        await streamEntry(entry, async bytes => {
            const decoder = new TextDecoder('utf-8', { fatal: true });
            let size = 0;
            const stream = bytes.pipeTo(new WritableStream({
                write(chunk) {
                    size += chunk.length;
                    if (size > MANIFEST_LIMIT) throw new Error('Oversized model manifest');
                    text += decoder.decode(chunk, { stream: true });
                },
            }));
            await stream;
            text += decoder.decode();
        }, signal);
        const manifest = readPackageManifest(text);
        if (files.size !== manifest.files.length + 1) throw new Error('Unexpected package file list');
        for (const file of manifest.files) {
            if (files.get(file.path)?.uncompressedSize !== file.size) throw new Error(`Missing or invalid file: ${file.path}`);
        }
        return await run(manifest, (file, write) => streamEntry(files.get(file.path)!, write, signal));
    } finally {
        await zip.close();
    }
}
