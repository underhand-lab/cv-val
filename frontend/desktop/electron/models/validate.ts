import { readPackageManifest, validatePackageEntrypoint } from '../../../../backend/javascript/models/shared/package-manifest';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { Readable, Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { PackageManifest, ModelTransfer } from '../../../../backend/javascript/models/shared/contract';
import { MANIFEST_LIMIT } from '../../../../backend/javascript/models/shared/validation';
import { reportBytes } from '../../../../backend/javascript/models/shared/transfer';
import type { PackageFile } from './package-source';

export async function copyVerified(stream: Readable, target: string, limit: number, sha256: string, size: number, signal?: AbortSignal, onBytes?: (count: number) => void): Promise<void> {
    let bytes = 0;
    const hash = createHash('sha256');
    const verify = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
            bytes += chunk.length;
            if (bytes > limit) {
                callback(new Error('Model file exceeds its declared size limit'));
                return;
            }
            hash.update(chunk);
            onBytes?.(chunk.length);
            callback(null, chunk);
        },
        flush(callback) {
            callback((bytes !== size) || hash.digest('hex') !== sha256
                ? new Error('Model file size or SHA-256 does not match') : undefined);
        },
    });
    await pipeline(stream, verify, createWriteStream(target, { flags: 'wx' }), { signal });
}

export async function stagePackage(files: Map<string, PackageFile>, directory: string, transfer?: ModelTransfer): Promise<PackageManifest> {
    const entry = files.get('manifest.json');
    if (!entry || entry.size > MANIFEST_LIMIT) throw new Error('Missing or oversized model manifest');
    const chunks: Buffer[] = [];
    let size = 0;
    await pipeline(await entry.open(), new Writable({
        write(chunk: Buffer, _encoding, callback) {
            size += chunk.length;
            if (size > MANIFEST_LIMIT) {
                callback(new Error('Oversized model manifest'));
                return;
            }
            chunks.push(chunk);
            callback();
        },
    }), { signal: transfer?.signal });
    const manifest = readPackageManifest(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    if (files.size !== manifest.files.length + 1) throw new Error('Unexpected package file list');

    const progress = reportBytes(transfer, 'installing', manifest.files.reduce((sum, file) => sum + file.size, 0));
    for (const info of manifest.files) {
        const file = files.get(info.path);
        if (!file || file.size !== info.size) throw new Error(`Missing or invalid file: ${info.path}`);
        const target = join(directory, info.path);
        await mkdir(join(directory, posix.dirname(info.path)), { recursive: true });
        await copyVerified(await file.open(), target, info.size, info.sha256, info.size, transfer?.signal, progress);
    }

    await validatePackageEntrypoint(manifest, path => readFile(join(directory, path), 'utf8'),
        async path => Uint8Array.from(await readFile(join(directory, path))));
    return manifest;
}
