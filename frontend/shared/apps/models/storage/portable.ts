import { validateInstalledTargetSchemas, validatePackageEntrypoint } from '../../../../../backend/javascript/models/shared/package-manifest';
import { describeModel, type InstalledModel, type ModelLease, type PackageManifest, type ModelStorage, type ModelTransfer } from '../../../../../backend/javascript/models/shared/contract';
import { checkTransfer, reportBytes, transferError } from '../../../../../backend/javascript/models/shared/transfer';
import { PACKAGE_LIMIT, httpsUrl } from '../../../../../backend/javascript/models/shared/validation';
import { collectEngines, engineAssetKeys, engineUrl, holdEngine, readEngine, storeEngine } from './engine-files';
import { assetStorage, preferredBackend } from './assets';
import { bytesToBlob, checkedBytes, fetchBytes } from './bytes';
import { findModel, forgetModel, listStoredModels, saveModel, type StoredModel } from './database';
import { holdGeneration, ifGenerationUnused } from './lease-lock';
import { getBundledPipeline } from '../bundled-pipelines';
import { bundledSource, portableCatalog, remoteCatalog } from './sources';
import { withModelZip, type PackageSource } from './zip';

class PortableModels implements ModelStorage {
    readonly nativePicker = false;
    private queue: Promise<unknown> = Promise.resolve();
    private readonly leases = new Map<string, number>();

    private sequence<T>(run: () => Promise<T>): Promise<T> {
        const operation = this.queue.then(async () => {
            if (!navigator.locks) return run();
            return await navigator.locks.request('cvval-model-index', () => run());
        });
        this.queue = operation.catch(() => {});
        return operation;
    }

    list(): Promise<InstalledModel[]> {
        return this.sequence(async () => (await listStoredModels())
            .filter(entry => entry.manifest.schemaVersion === 3).map(entry => describeModel(entry.manifest)));
    }

    catalog = portableCatalog;

    private async transfer<T>(transfer: ModelTransfer | undefined, run: () => Promise<T>): Promise<T> {
        checkTransfer(transfer);
        transfer?.onProgress?.({ phase: 'preparing', received: 0 });
        try {
            return await run();
        } catch (error) {
            return transferError(error, transfer);
        }
    }

    async importPackage(kind: 'zip' | 'folder', blob?: Blob, transfer?: ModelTransfer): Promise<InstalledModel | null> {
        if (kind !== 'zip' || !blob) throw new Error('Select a model ZIP package');
        return this.transfer(transfer, () => this.sequence(() => withModelZip(blob,
            (manifest, source) => this.publish(manifest, source, transfer), transfer?.signal)));
    }

    async download(id: string, version: string, transfer?: ModelTransfer): Promise<InstalledModel> {
        return this.transfer(transfer, async () => {
            const bundled = bundledSource(id, version, transfer?.signal);
            if (bundled) return this.sequence(() => this.publish(bundled.manifest, bundled.source, transfer, 'downloading'));
            const entry = (await remoteCatalog(transfer?.signal)).find(model => model.id === id && model.version === version);
            if (!entry) throw new Error('Model is unavailable in the configured catalog');
            const progress = reportBytes(transfer, 'downloading', entry.size);
            const source = await fetchBytes(httpsUrl(entry.url), entry.size, 300_000, transfer?.signal);
            const archive = await bytesToBlob(await checkedBytes(source, entry.size, entry, transfer?.signal, progress));
            return this.sequence(() => withModelZip(archive, (manifest, source) => {
                if (manifest.id !== entry.id || manifest.version !== entry.version) {
                    throw new Error('Downloaded package does not match its catalog entry');
                }
                return this.publish(manifest, source, transfer);
            }, transfer?.signal));
        });
    }

    private async publish(
        manifest: PackageManifest, source: PackageSource, transfer?: ModelTransfer,
        phase: 'installing' | 'downloading' = 'installing',
    ): Promise<InstalledModel> {
        checkTransfer(transfer);
        if (manifest.schemaVersion !== 3) throw new Error('Only v3 model packages are supported');
        const total = manifest.files.reduce((sum, file) => sum + file.size, 0);
        if (total > PACKAGE_LIMIT) {
            throw new Error('Model package exceeds the size limit');
        }
        const previous = await findModel(manifest.id);
        const entry: StoredModel = { manifest, generation: crypto.randomUUID(), backend: await preferredBackend() };
        const backend = assetStorage[entry.backend];
        const key = (path: string) => `${entry.generation}/${path}`;
        const progress = reportBytes(transfer, phase, total);
        const engines = engineAssetKeys(manifest);
        const read = (path: string) => engines.has(path) ? readEngine(engines.get(path)!) : backend.read(key(path));
        try {
            for (const file of manifest.files) {
                checkTransfer(transfer);
                await source(file, async bytes => {
                    const checked = await checkedBytes(bytes, file.size, file, transfer?.signal, progress);
                    const engine = engines.get(file.path);
                    if (engine) await storeEngine(engine, await bytesToBlob(checked));
                    else await backend.write(key(file.path), checked);
                });
            }
            await validatePackageEntrypoint(manifest, async path => (await read(path)).text(),
                async path => new Uint8Array(await (await read(path)).arrayBuffer()));
            if (manifest.schemaVersion === 3) {
                await validateInstalledTargetSchemas(manifest, async path => (await read(path)).text(),
                    (await listStoredModels()).map(model => ({
                        manifest: model.manifest,
                        readText: async path => (await assetStorage[model.backend].read(`${model.generation}/${path}`)).text(),
                    })));
            }
            checkTransfer(transfer);
            transfer?.onProgress?.({ phase: 'committing', received: 0 });
            await saveModel(entry);
        } catch (error) {
            await backend.remove(entry.generation).catch(console.warn);
            await collectEngines(engines.values()).catch(console.warn);
            throw error;
        }
        if (previous) await this.collect(previous).catch(console.warn);
        return describeModel(manifest);
    }

    remove(id: string): Promise<void> {
        return this.sequence(async () => {
            const entry = await findModel(id);
            if (entry) {
                await forgetModel(id);
                await this.collect(entry).catch(console.warn);
            }
        });
    }

    acquire(id: string, transfer?: ModelTransfer): Promise<ModelLease | null> {
        return this.transfer(transfer, () => this.sequence(async () => {
            checkTransfer(transfer);
            const entry = await findModel(id);
            if (entry?.manifest.schemaVersion === 3) return this.open(entry);
            const bundled = getBundledPipeline(id);
            if (!bundled?.bundled) return null;
            return { model: describeModel(bundled.manifest), asset: bundled.asset, release: async () => {} };
        }));
    }

    private async open(entry: StoredModel): Promise<ModelLease> {
        const unlock = await holdGeneration(entry.generation);
        const urls = new Map<string, string>();
        const engines = engineAssetKeys(entry.manifest);
        const unlockEngines: (() => Promise<void>)[] = [];
        const releaseLocks = () => Promise.all([...unlockEngines.map(release => release()), unlock()]);
        const backend = assetStorage[entry.backend];
        const revoke = () => {
            urls.forEach(url => { if (url.startsWith('blob:')) URL.revokeObjectURL(url); });
            urls.clear();
        };
        try {
            for (const engine of new Set(engines.values())) unlockEngines.push(await holdEngine(engine));
            for (const file of entry.manifest.files) {
                const engine = engines.get(file.path);
                urls.set(file.path, engine ? await engineUrl(engine) : await backend.url(`${entry.generation}/${file.path}`));
            }
        } catch (error) {
            revoke();
            await releaseLocks();
            throw error;
        }
        this.leases.set(entry.generation, (this.leases.get(entry.generation) ?? 0) + 1);
        let released = false;
        return {
            model: describeModel(entry.manifest),
            asset(path) {
                const url = urls.get(path);
                if (!url) throw new Error(`Model asset is unavailable: ${path}`);
                return url;
            },
            release: async () => {
                if (released) return;
                released = true;
                revoke();
                const remaining = this.leases.get(entry.generation)! - 1;
                if (remaining) this.leases.set(entry.generation, remaining);
                else this.leases.delete(entry.generation);
                await releaseLocks();
                await this.sequence(() => this.collect(entry)).catch(console.warn);
            },
        };
    }

    private async collect(entry: StoredModel): Promise<void> {
        if (this.leases.has(entry.generation) || (await findModel(entry.manifest.id))?.generation === entry.generation) return;
        await ifGenerationUnused(entry.generation, () => assetStorage[entry.backend].remove(entry.generation));
        await collectEngines(engineAssetKeys(entry.manifest).values());
    }
}

export const portableModels: ModelStorage = new PortableModels();
