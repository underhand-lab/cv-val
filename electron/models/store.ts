import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describeModel, type InstalledModel, type PackageManifest, type ModelTransfer } from '../../@shared/models/contract';
import { readFolder, readZip } from './package-source';
import { checkTransfer, transferError } from '../../@shared/models/transfer';
import { readPackageManifest } from '../../@shared/models/package-manifest';
import { stagePackage } from './validate';

interface Version {
    key: string;
    manifest: PackageManifest;
}

export class ModelStore {
    private readonly active = new Map<string, Version>();
    private readonly leases = new Map<string, { owner: number; version: Version }>();
    private queue: Promise<unknown> = Promise.resolve();
    private initialization?: Promise<void>;

    constructor(private readonly root: string) {}

    private async restore(): Promise<void> {
        await mkdir(this.root, { recursive: true });
        const index = await readFile(join(this.root, 'index.json'), 'utf8').catch((error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') return '[]';
            throw error;
        });
        for (const { key, manifest } of JSON.parse(index)) {
            if (typeof key !== 'string' || !/^version-[a-zA-Z0-9]+$/.test(key)) {
                throw new Error('Invalid model storage index');
            }
            const validated = readPackageManifest(JSON.stringify(manifest));
            this.active.set(validated.id, { key, manifest: validated });
        }
    }

    private sequence<T>(work: () => Promise<T> | T): Promise<T> {
        const operation = this.queue.then(async () => {
            await (this.initialization ??= this.restore());
            return work();
        });
        this.queue = operation.catch(() => {});
        return operation;
    }

    private async publish(next: Map<string, Version>): Promise<void> {
        const temporary = join(this.root, `index-${randomUUID()}.tmp`);
        try {
            await writeFile(temporary, JSON.stringify([...next.values()]), { flag: 'wx' });
            await rename(temporary, join(this.root, 'index.json'));
        } finally {
            await rm(temporary, { force: true }).catch(console.error);
        }
    }

    list(): Promise<InstalledModel[]> {
        return this.sequence(() => [...this.active.values()].map(value => describeModel(value.manifest)));
    }

    install(source: string, kind: 'folder' | 'zip', expected?: { id: string; version: string }, transfer?: ModelTransfer): Promise<InstalledModel> {
        return this.sequence(async () => {
            checkTransfer(transfer);
            const directory = await mkdtemp(join(this.root, 'version-'));
            try {
                const manifest = kind === 'folder'
                    ? await stagePackage(await readFolder(source), directory, transfer)
                    : await readZip(source, files => stagePackage(files, directory, transfer));
                if (expected && (manifest.id !== expected.id || manifest.version !== expected.version)) {
                    throw new Error('Downloaded package does not match its catalog entry');
                }
                const key = directory.slice(this.root.length + 1);
                const previous = this.active.get(manifest.id);
                const version = { key, manifest };
                checkTransfer(transfer);
                transfer?.onProgress?.({ phase: 'committing', received: 0 });
                await this.publish(new Map(this.active).set(manifest.id, version));
                this.active.set(manifest.id, version);
                if (previous) await this.collect(previous);
                return describeModel(manifest);
            } catch (error) {
                await rm(directory, { recursive: true, force: true }).catch(console.error);
                return transferError(error, transfer);
            }
        });
    }

    remove(id: string): Promise<void> {
        return this.sequence(async () => {
            const version = this.active.get(id);
            if (!version) return;
            const next = new Map(this.active);
            next.delete(id);
            await this.publish(next);
            this.active.delete(id);
            await this.collect(version);
        });
    }

    acquire(id: string, owner: number): Promise<{ model: InstalledModel; token: string; baseUrl: string } | null> {
        return this.sequence(() => {
            const version = this.active.get(id);
            if (!version) return null;
            const token = randomUUID();
            this.leases.set(token, { owner, version });
            return { model: describeModel(version.manifest), token, baseUrl: `cvval-model://${token}/` };
        });
    }

    release(token: string, owner: number): Promise<void> {
        return this.sequence(async () => {
            const lease = this.leases.get(token);
            if (lease?.owner !== owner) return;
            this.leases.delete(token);
            await this.collect(lease.version);
        });
    }

    async releaseOwner(owner: number): Promise<void> {
        await this.sequence(async () => {
            for (const [token, lease] of this.leases) {
                if (lease.owner === owner) {
                    this.leases.delete(token);
                    await this.collect(lease.version);
                }
            }
        });
    }

    asset(token: string, path: string): string | undefined {
        const version = this.leases.get(token)?.version;
        if (version?.manifest.files.some(file => file.path === path)) return join(this.root, version.key, path);
    }

    private async collect(version: Version): Promise<void> {
        if (this.active.get(version.manifest.id) === version ||
            [...this.leases.values()].some(lease => lease.version === version)) return;
        await rm(join(this.root, version.key), { recursive: true, force: true }).catch(console.error);
    }
}
