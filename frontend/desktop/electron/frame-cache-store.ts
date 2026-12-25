import { app } from 'electron';
import { mkdir, readdir, rm, stat, utimes } from 'node:fs/promises';
import path from 'node:path';

const root = () => path.join(app.getPath('userData'), 'frame-cache', 'v1');
/** Tests lower the limit, which the native decoder reads as well. */
export const entryLimit = Number(process.env.CVVAL_FRAME_CACHE_LIMIT) || 8 * 1024 ** 3;
const totalLimit = 2 * entryLimit;
const expiration = 7 * 24 * 60 * 60 * 1000;
const entries = new Map<string, { users: number; bytes: number }>();
let queue = Promise.resolve();

export function reserveFrameCache(key: string) {
  const work = queue.then(async () => {
    const directory = path.join(root(), key);
    await mkdir(root(), { recursive: true });
    const inactive: { path: string; bytes: number; used: number }[] = [];
    for (const entry of await readdir(root(), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const location = path.join(root(), entry.name);
      if (entries.has(location)) continue;
      const partial = /^([a-z]+-[a-f0-9]{64})\.(\d+)\.[a-f0-9-]+\.partial$/.exec(entry.name);
      if (partial) {
        const pid = Number(partial[2]);
        if (!entries.has(path.join(root(), partial[1])) && Number.isSafeInteger(pid) && pid > 0) {
          try { process.kill(pid, 0); } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ESRCH') await rm(location, { recursive: true, force: true });
          }
        }
        continue;
      }
      if (!/^[a-z]+-[a-f0-9]{64}$/.test(entry.name)) continue;
      const files = await Promise.all(['frames.rgb', 'frames.rgb.pts', 'manifest.json']
        .map(name => stat(path.join(location, name)).catch(() => undefined)));
      const manifest = files[2];
      const bytes = files.reduce((sum, file) => sum + (file?.size ?? 0), 0);
      if (!manifest || Date.now() - manifest.mtimeMs > expiration || bytes > entryLimit + 65536) {
        await rm(location, { recursive: true, force: true });
        continue;
      }
      inactive.push({ path: location, bytes, used: manifest.mtimeMs });
    }
    const active = entries.get(directory);
    const saved = inactive.find(entry => entry.path === directory);
    const bytes = active?.bytes ?? saved?.bytes ?? entryLimit;
    let total = [...entries.values()].reduce((sum, entry) => sum + entry.bytes, 0)
      + inactive.reduce((sum, entry) => sum + entry.bytes, 0) + (saved || active ? 0 : bytes);
    for (const entry of inactive.sort((a, b) => a.used - b.used)) {
      if (total <= totalLimit) break;
      if (entry.path === directory) continue;
      await rm(entry.path, { recursive: true, force: true });
      total -= entry.bytes;
    }
    if (total > totalLimit) throw new Error('Frame cache exceeds the 16 GiB limit');
    const reservation = active ?? { users: 0, bytes };
    reservation.users++;
    entries.set(directory, reservation);
    return {
      directory,
      async complete(bytes: number) {
        reservation.bytes = bytes;
        const now = new Date();
        await utimes(path.join(directory, 'manifest.json'), now, now);
      },
      release() {
        if (--reservation.users === 0) entries.delete(directory);
      },
    };
  });
  queue = work.then(() => {}, () => {});
  return work;
}
