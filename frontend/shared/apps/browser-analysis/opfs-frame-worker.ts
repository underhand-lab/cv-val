/// <reference lib="webworker" />
import { createSHA256 } from 'hash-wasm';
import { entryLimit, reserveCache } from './opfs-cache-policy';
import type { VideoSessionMetadata } from '@shared/video-core';

const profile = 'cvval-webcodecs-rgb24-v1:mediabunny-1.66.5:' + navigator.userAgent;
const record = new DataView(new ArrayBuffer(8));
let pixels: FileSystemSyncAccessHandle | undefined;
let times: FileSystemSyncAccessHandle | undefined;
let root: FileSystemDirectoryHandle | undefined;
let lease: Awaited<ReturnType<typeof reserveCache>> | undefined;
let key: string;
let width: number;
let height: number;
let size: number;
let sourceSha256: string | undefined;
let complete = false;

export type FrameStorageRequest =
    | { op: 'open'; file: Blob; width: number; height: number }
    | { op: 'write'; slot: number; timestampMs: number; pixels: Uint8Array<ArrayBuffer> }
    | { op: 'read'; slot: number }
    | { op: 'finish'; slots: number[]; metadata: VideoSessionMetadata }
    | { op: 'close' };

async function openFiles(directory: FileSystemDirectoryHandle) {
    pixels = await (await directory.getFileHandle('frames.rgb', { create: true })).createSyncAccessHandle();
    times = await (await directory.getFileHandle('frames.rgb.pts', { create: true })).createSyncAccessHandle();
}

function readAt(slot: number, rgb: Uint8Array<ArrayBuffer>) {
    if (pixels!.read(rgb, { at: slot * size }) !== size || times!.read(record, { at: slot * 8 }) !== 8) {
        throw new Error('Incomplete OPFS frame');
    }
    return record.getFloat64(0, true);
}

function writeAt(slot: number, rgb: Uint8Array<ArrayBuffer>, timestamp: number) {
    record.setFloat64(0, timestamp, true);
    if (pixels!.write(rgb, { at: slot * size }) !== size || times!.write(record, { at: slot * 8 }) !== 8) {
        throw new Error('Incomplete OPFS frame write');
    }
}

async function writeManifest(directory: FileSystemDirectoryHandle, manifest: object) {
    const file = await directory.getFileHandle('manifest.json', { create: true });
    const handle = await file.createSyncAccessHandle();
    try {
        const bytes = new TextEncoder().encode(JSON.stringify(manifest));
        if (handle.write(bytes, { at: 0 }) !== bytes.length) throw new Error('Incomplete OPFS manifest write');
        handle.truncate(bytes.length);
        handle.flush();
    } finally { handle.close(); }
}

async function openCache(file: Blob) {
    let origin: FileSystemDirectoryHandle;
    try {
        if (!navigator.locks || !navigator.storage?.getDirectory ||
            typeof FileSystemFileHandle.prototype.createSyncAccessHandle !== 'function') return { disabled: true };
        origin = await navigator.storage.getDirectory();
    } catch { return { disabled: true }; }

    const hasher = await createSHA256().catch(() => undefined);
    if (hasher && typeof file.stream === 'function') {
        const reader = file.stream().getReader();
        try {
            for (;;) {
                const chunk = await reader.read();
                if (chunk.done) break;
                hasher.update(chunk.value);
            }
        } finally { reader.releaseLock(); }
        sourceSha256 = hasher.digest();
        hasher.init().update(sourceSha256).update(profile);
        key = 'webcodecs-' + hasher.digest();
    } else key = 'session-' + crypto.randomUUID();
    try {
        root = await (await origin.getDirectoryHandle('frame-cache', { create: true })).getDirectoryHandle('v1', { create: true });
    } catch (error) {
        if (error instanceof DOMException && ['SecurityError', 'NotAllowedError', 'NotSupportedError'].includes(error.name)) return { disabled: true };
        throw error;
    }
    lease = await reserveCache(root, key);
    if (!lease) return { disabled: true };
    const directory = lease.directory;
    const fileHandle = await directory.getFileHandle('manifest.json').catch(() => undefined);
    const manifestFile = await fileHandle?.getFile();
    const manifest = await manifestFile?.text().then(text => JSON.parse(text)).catch(() => undefined);
    await openFiles(directory);
    if (sourceSha256 && manifestFile && Date.now() - manifestFile.lastModified <= 7 * 24 * 60 * 60 * 1000 &&
        manifest?.version === 1 && manifest.state === 'complete' && manifest.decoderProfile === profile &&
        manifest.sourceSha256 === sourceSha256 && manifest.width === width && manifest.height === height &&
        manifest.pixelFormat === 'rgb24' && manifest.timestampUnit === 'ms' && manifest.orientation === 'display' &&
        manifest.videoBackend === 'webcodecs' && manifest.decodingDevice === 'unknown' && manifest.decodingOutput === 'rgb24-cache' &&
        Number.isSafeInteger(manifest.frameCount) && manifest.frameCount > 0 &&
        manifest.frameCount * (size + 8) <= entryLimit && Number.isFinite(manifest.fps) && manifest.fps > 0 &&
        Number.isFinite(manifest.durationSeconds) && manifest.durationSeconds >= 0 &&
        pixels!.getSize() === manifest.frameCount * size && times!.getSize() === manifest.frameCount * 8) {
        let previous = -Infinity;
        for (let slot = 0; slot < manifest.frameCount; slot++) {
            if (times!.read(record, { at: slot * 8 }) !== 8) break;
            const timestamp = record.getFloat64(0, true);
            if (!Number.isFinite(timestamp) || timestamp < previous) break;
            previous = timestamp;
            if (slot + 1 === manifest.frameCount) {
                await writeManifest(directory, manifest);
                complete = true;
                return { count: manifest.frameCount, duration: manifest.durationSeconds, fps: manifest.fps };
            }
        }
    }
    if (fileHandle) await directory.removeEntry('manifest.json');
    pixels!.truncate(0);
    times!.truncate(0);
    return {};
}

async function finish(slots: number[], metadata: VideoSessionMetadata) {
    const desired = slots.slice();
    const positions = new Map(slots.map(slot => [slot, slot]));
    const occupants = new Map(positions);
    const first = new Uint8Array(size);
    const second = new Uint8Array(size);
    // Move records in place, keeping at most two RGB records in memory.
    for (let destination = 0; destination < desired.length; destination++) {
        const wanted = desired[destination];
        const source = positions.get(wanted)!;
        if (source === destination) continue;
        const timestamp = readAt(source, first);
        const displaced = occupants.get(destination);
        if (displaced !== undefined) {
            const displacedTime = readAt(destination, second);
            writeAt(source, second, displacedTime);
            occupants.set(source, displaced);
            positions.set(displaced, source);
        } else occupants.delete(source);
        writeAt(destination, first, timestamp);
        occupants.set(destination, wanted);
        positions.set(wanted, destination);
    }
    pixels!.truncate(slots.length * size);
    times!.truncate(slots.length * 8);
    pixels!.flush();
    times!.flush();
    if (sourceSha256) await writeManifest(lease!.directory, {
        version: 1, state: 'complete', pixelFormat: 'rgb24', timestampUnit: 'ms', orientation: 'display',
        width, height, frameCount: slots.length, durationSeconds: metadata.duration, fps: metadata.fps,
        sourceSha256, decoderProfile: profile, videoBackend: 'webcodecs', decodingDevice: 'unknown', decodingOutput: 'rgb24-cache',
    });
    complete = true;
}

async function execute(request: FrameStorageRequest) {
    switch (request.op) {
        case 'open':
            ({ width, height } = request);
            size = width * height * 3;
            return openCache(request.file);
        case 'write':
            if ((request.slot + 1) * (size + 8) > entryLimit) throw new Error('Decoded video exceeds the 8 GiB frame cache limit');
            writeAt(request.slot, request.pixels, request.timestampMs);
            return;
        case 'read': {
            const rgb = new Uint8Array(size);
            const timestampMs = readAt(request.slot, rgb);
            return { rgb, timestampMs };
        }
        case 'finish': return finish(request.slots, request.metadata);
        case 'close':
            try {
                pixels?.close();
                times?.close();
                if (lease && (!complete || !sourceSha256)) await root!.removeEntry(key, { recursive: true });
            } finally { await lease?.release(); }
    }
}

let queue = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<{ id: number; request: FrameStorageRequest }>) => {
    queue = queue.then(async () => {
        try {
            const value = await execute(data.request);
            self.postMessage({ id: data.id, value }, { transfer: value && 'rgb' in value ? [value.rgb.buffer] : [] });
        } catch (error) {
            self.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) });
        }
    });
};
