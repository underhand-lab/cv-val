import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describeModel, type InstalledModel, type PackageManifest, type ModelTransfer } from '../../../../backend/javascript/models/shared/contract';
import { readFolder, readZip } from './package-source';
import { checkTransfer, transferError } from '../../../../backend/javascript/models/shared/transfer';
import { readPackageManifest, validateInstalledTargetSchemas } from '../../../../backend/javascript/models/shared/package-manifest';
import { collectEngineFiles, shareEngineFiles } from './engine-files';
import { stagePackage } from './validate';
import { withStoreLock } from './store-lock';

interface Version {
    key: string;
    manifest: PackageManifest;
}

export class ModelStore {
    private readonly inactive: Version[] = [];
    private readonly active = new Map<string, Version>();
    private readonly leases = new Map<string, { owner: number; version: Version }>();
    private queue: Promise<unknown> = Promise.resolve();

    constructor(private readonly root: string, private readonly bundledRoot?: string) {}

    private async restore(): Promise<void> {
        const index = await readFile(join(this.root, 'index.json'), 'utf8').catch((error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') return '[]';
            throw error;
        });
        this.active.clear();
        this.inactive.length = 0;
        for (const { key, manifest } of JSON.parse(index)) {
            if (typeof key !== 'string' || !/^version-[a-zA-Z0-9]+$/.test(key)) {
                throw new Error('Invalid model storage index');
            }
            if (manifest?.schemaVersion === 1 || manifest?.schemaVersion === 2) {
                this.inactive.push({ key, manifest });
                continue;
            }
            const validated = readPackageManifest(JSON.stringify(manifest));
            this.active.set(validated.id, { key, manifest: validated });
        }
    }

    private sequence<T>(work: () => Promise<T> | T): Promise<T> {
        const operation = this.queue.then(() => withStoreLock(this.root, async () => {
            await this.restore();
            return work();
        }));
        this.queue = operation.catch(() => {});
        return operation;
    }

    private async publish(next: Map<string, Version>): Promise<void> {
        const temporary = join(this.root, `index-${randomUUID()}.tmp`);
        try {
            await writeFile(temporary, JSON.stringify([...this.inactive.filter(entry => !next.has(entry.manifest.id)), ...next.values()]), { flag: 'wx' });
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
            let staged: PackageManifest | undefined;
            try {
                const manifest = staged = kind === 'folder'
                    ? await stagePackage(await readFolder(source), directory, transfer)
                    : await readZip(source, files => stagePackage(files, directory, transfer));
                if (expected && (manifest.id !== expected.id || manifest.version !== expected.version)) {
                    throw new Error('Downloaded package does not match its catalog entry');
                }
                if (manifest.schemaVersion === 3) {
                    await validateInstalledTargetSchemas(manifest, file => readFile(join(directory, file), 'utf8'),
                        [...this.active.values()].map(model => ({
                            manifest: model.manifest,
                            readText: file => readFile(join(this.root, model.key, file), 'utf8'),
                        })));
                }
                const key = directory.slice(this.root.length + 1);
                const previous = this.active.get(manifest.id) ?? this.inactive.find(entry => entry.manifest.id === manifest.id);
                const version = { key, manifest };
                checkTransfer(transfer);
                transfer?.onProgress?.({ phase: 'committing', received: 0 });
                await shareEngineFiles(this.root, directory, manifest, this.bundledRoot);
                checkTransfer(transfer);
                await this.publish(new Map(this.active).set(manifest.id, version));
                this.active.set(manifest.id, version);
                if (previous) await this.collect(previous);
                return describeModel(manifest);
            } catch (error) {
                await rm(directory, { recursive: true, force: true }).catch(console.error);
                if (staged) await collectEngineFiles(this.root, staged).catch(console.error);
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
        return this.sequence(async () => {
            const version = this.active.get(id);
            if (!version) return null;
            const token = randomUUID();
            await writeFile(this.leasePath(version, token), '', { flag: 'wx' });
            this.leases.set(token, { owner, version });
            return { model: describeModel(version.manifest), token, baseUrl: `cvval-model://${token}/` };
        });
    }

    release(token: string, owner: number): Promise<void> {
        return this.sequence(async () => {
            const lease = this.leases.get(token);
            if (lease?.owner !== owner) return;
            await rm(this.leasePath(lease.version, token), { force: true });
            this.leases.delete(token);
            await this.collect(lease.version);
        });
    }

    async releaseOwner(owner: number): Promise<void> {
        await this.sequence(async () => {
            for (const [token, lease] of this.leases) {
                if (lease.owner === owner) {
                    await rm(this.leasePath(lease.version, token), { force: true });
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

    private leasePath(version: Version, token: string) {
        return join(this.root, version.key, `.lease-${process.pid}-${token}`);
    }

    private async collect(version: Version): Promise<void> {
        if (this.active.get(version.manifest.id)?.key === version.key) return;
        const directory = join(this.root, version.key);
        try {
            const entries = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
                if (error.code === 'ENOENT') return [];
                throw error;
            });
            for (const entry of entries) {
                const match = /^\.lease-(\d+)-[a-f0-9-]+$/.exec(entry);
                if (!match) continue;
                try {
                    process.kill(Number(match[1]), 0);
                    return;
                } catch (error) {
                    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
                }
            }
            await rm(directory, { recursive: true, force: true });
            await collectEngineFiles(this.root, version.manifest);
        } catch (error) {
            console.error(error);
        }
    }
}
