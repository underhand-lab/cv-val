/// <reference lib="dom.asynciterable" />
export const entryLimit = 8 * 1024 ** 3;
const expiration = 7 * 24 * 60 * 60 * 1000;
const lockName = (key: string) => 'cvval-frame-v1:' + key;

export async function reserveCache(root: FileSystemDirectoryHandle, key: string) {
    const release = Promise.withResolvers<void>();
    const acquired = Promise.withResolvers<FileSystemDirectoryHandle | undefined>();
    const lease = navigator.locks.request(lockName(key), { ifAvailable: true }, async lock => {
        if (!lock) { acquired.resolve(undefined); return; }
        const directory = await navigator.locks.request(lockName('budget'), async () => {
            const inactive: { name: string; used: number; bytes: number }[] = [];
            let total = entryLimit;
            for await (const [name, handle] of root.entries()) {
                if (handle.kind !== 'directory' || name === key) continue;
                await navigator.locks.request(lockName(name), { ifAvailable: true }, async lock => {
                    if (!lock) { total += entryLimit; return; }
                    const existing = handle as FileSystemDirectoryHandle;
                    const manifest = await existing.getFileHandle('manifest.json')
                        .then(file => file.getFile()).catch(() => undefined);
                    const data = await manifest?.text().then(text => JSON.parse(text)).catch(() => undefined);
                    const bytes = data?.frameCount * (data?.width * data?.height * 3 + 8);
                    if (!manifest || !Number.isSafeInteger(bytes) || bytes <= 0 || bytes > entryLimit ||
                        Date.now() - manifest.lastModified > expiration) {
                        await root.removeEntry(name, { recursive: true });
                        return;
                    }
                    total += bytes;
                    inactive.push({ name, used: manifest.lastModified, bytes });
                });
            }
            for (const entry of inactive.sort((a, b) => a.used - b.used)) {
                if (total <= 2 * entryLimit) break;
                await navigator.locks.request(lockName(entry.name), { ifAvailable: true }, async lock => {
                    if (!lock) return;
                    await root.removeEntry(entry.name, { recursive: true });
                    total -= entry.bytes;
                });
            }
            if (total > 2 * entryLimit) throw new Error('Frame cache exceeds the 16 GiB limit');
            return root.getDirectoryHandle(key, { create: true });
        });
        acquired.resolve(directory);
        await release.promise;
    }).catch(acquired.reject);
    const directory = await acquired.promise;
    if (!directory) return;
    return { directory, async release() { release.resolve(); await lease; } };
}
