import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout } from 'node:timers/promises';

// SQLite supplies a crash-released, cross-process lock. The model index remains JSON.
export async function withStoreLock<T>(root: string, work: () => Promise<T> | T): Promise<T> {
    await mkdir(root, { recursive: true });
    const database = new DatabaseSync(join(root, 'store-lock.sqlite'));
    const deadline = performance.now() + 120_000;
    try {
        for (;;) {
            try {
                database.exec('BEGIN IMMEDIATE');
                break;
            } catch (error) {
                if ((error as { errcode?: number }).errcode !== 5 || performance.now() >= deadline) throw error;
                await setTimeout(50);
            }
        }
        return await work();
    } finally {
        database.close();
    }
}
