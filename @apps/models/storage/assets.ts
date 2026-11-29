import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { bytesToBlob } from './bytes';
import { databaseRequest, type StoredModel } from './database';

type Backend = StoredModel['backend'];
type ByteStream = ReadableStream<Uint8Array<ArrayBuffer>>;

export interface AssetStorage {
    write(key: string, bytes: ByteStream): Promise<void>;
    read(key: string): Promise<Blob>;
    url(key: string): Promise<string>;
    remove(generation: string): Promise<void>;
}

function requireBlob(blob?: Blob): Blob {
    if (!blob) throw new Error('Model file is missing from storage');
    return blob;
}

const indexedFiles: AssetStorage = {
    async write(key, bytes) {
        const blob = await bytesToBlob(bytes);
        await databaseRequest('files', 'readwrite', store => store.put(blob, key));
    },
    async read(key) {
        return requireBlob(await databaseRequest('files', 'readonly', store => store.get(key)));
    },
    async url(key) {
        return URL.createObjectURL(await this.read(key));
    },
    async remove(generation) {
        const range = IDBKeyRange.bound(`${generation}/`, `${generation}/\uffff`);
        await databaseRequest('files', 'readwrite', store => store.delete(range));
    },
};

async function opfsRoot(): Promise<FileSystemDirectoryHandle> {
    const root = await navigator.storage.getDirectory();
    return root.getDirectoryHandle('cvval-models', { create: true });
}

async function opfsFile(key: string, create: boolean): Promise<FileSystemFileHandle> {
    const parts = key.split('/');
    const name = parts.pop()!;
    let directory = await opfsRoot();
    for (const part of parts) directory = await directory.getDirectoryHandle(part, { create });
    return directory.getFileHandle(name, { create });
}

const opfs: AssetStorage = {
    async write(key, bytes) {
        const file = await opfsFile(key, true);
        await bytes.pipeTo(await file.createWritable());
    },
    async read(key) {
        return (await opfsFile(key, false)).getFile();
    },
    async url(key) {
        return URL.createObjectURL(await this.read(key));
    },
    async remove(generation) {
        const root = await opfsRoot();
        await root.removeEntry(generation, { recursive: true }).catch(error => {
            if (!(error instanceof DOMException) || error.name !== 'NotFoundError') throw error;
        });
    },
};

const nativeDirectory = Capacitor.getPlatform() === 'ios' ? Directory.LibraryNoCloud : Directory.Data;
const nativePath = (key: string) => `models/${key}`;

function toBase64(bytes: Uint8Array): string {
    let raw = '';
    for (let offset = 0; offset < bytes.length; offset += 0x4000) {
        raw += String.fromCharCode(...bytes.subarray(offset, offset + 0x4000));
    }
    return btoa(raw);
}

const nativeFiles: AssetStorage = {
    async write(key, bytes) {
        const path = nativePath(key);
        let first = true;
        await bytes.pipeTo(new WritableStream({
            async write(chunk) {
                for (let offset = 0; offset < chunk.length; offset += 256 * 1024) {
                    const data = toBase64(chunk.subarray(offset, offset + 256 * 1024));
                    if (first) {
                        await Filesystem.writeFile({ path, data, directory: nativeDirectory, recursive: true });
                        first = false;
                    } else {
                        await Filesystem.appendFile({ path, data, directory: nativeDirectory });
                    }
                }
            },
        }));
    },
    async read(key) {
        const response = await fetch(await this.url(key));
        if (!response.ok) throw new Error('Model file is missing from app storage');
        return response.blob();
    },
    async url(key) {
        const { uri } = await Filesystem.getUri({ path: nativePath(key), directory: nativeDirectory });
        return Capacitor.convertFileSrc(uri);
    },
    async remove(generation) {
        await Filesystem.rmdir({ path: nativePath(generation), directory: nativeDirectory, recursive: true });
    },
};

export const assetStorage: Record<Backend, AssetStorage> = { opfs, idb: indexedFiles, mobile: nativeFiles };

export async function preferredBackend(): Promise<Backend> {
    if (Capacitor.isNativePlatform()) return 'mobile';
    if (!navigator.locks || !globalThis.FileSystemFileHandle?.prototype.createWritable) return 'idb';
    try {
        await opfsRoot();
        return 'opfs';
    } catch {
        return 'idb';
    }
}
