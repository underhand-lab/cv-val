import { modelChannels } from './channels';
import { registerAnalysis } from '../analysis';
import { DesktopCli } from '../desktop-cli';
import { app, BrowserWindow, dialog, ipcMain, net, protocol } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { downloadModel, modelCatalog } from '../../../../backend/javascript/models/node/catalog-download';
import type { InstalledModel, ModelTransfer } from '../../../../backend/javascript/models/shared/contract';
import { ModelStore } from '../../../../backend/javascript/models/node/store';
import { DesktopTransfers } from './transfers';
import { NativeAnalysis } from '../native-analysis';
import { FrameService } from '../frame-service';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { readPipelineResult } from '@backend/pipeline/result';

protocol.registerSchemesAsPrivileged([{
    scheme: 'cvval-frame',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}, {
    scheme: 'cvval-model',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}]);

export function registerModelStorage(): void {
    const root = join(app.getPath('userData'), 'models');
    const cliEntry = app.isPackaged
        ? join(process.resourcesPath, 'app.asar.unpacked/out/desktop-cli/desktop-worker.mjs')
        : undefined;
    const bundledRoot = app.isPackaged
        ? join(process.resourcesPath, 'app.asar.unpacked/out/renderer/external/models')
        : join(app.getAppPath(), 'public/external/models');
    const cli = new DesktopCli(root, cliEntry, bundledRoot);
    let store = new ModelStore(root);
    const nativeRoot = app.isPackaged ? join(process.resourcesPath, 'native') : join(app.getAppPath(), 'out/native');
    const legacyService = process.env.CV_VAL_NATIVE_SERVICE;
    const nativeExe = legacyService ?? join(nativeRoot, process.platform === 'win32' ? 'cvval-cli.exe' : 'cvval-cli');
    const nativeArgs = legacyService ? [] : ['service'];
    const libraryName = process.platform === 'win32' ? 'onnxruntime.dll' : process.platform === 'darwin' ? 'libonnxruntime.dylib' : 'libonnxruntime.so';
    const nativeRuntime = process.env.CV_VAL_ORT_LIBRARY ?? join(nativeRoot, libraryName);
    const native = nativeExe && nativeRuntime && existsSync(nativeExe) && existsSync(nativeRuntime) ? new NativeAnalysis(nativeExe, nativeRuntime, nativeArgs) : undefined;
    app.once('will-quit', () => { cli.discardAnalysisWorker(); native?.close(); });
    const pluginBundle = app.isPackaged ? join(process.resourcesPath, 'plugins') : join(app.getAppPath(), 'public/external/plugins');
    let pluginsReady: Promise<unknown> | undefined;
    // Call inside cli.sequence: the native service takes one request at a time.
    const ensurePlugins = () => pluginsReady ??= native!.request({ op: 'sync-default-plugins', storeRoot: root, pluginRoot: pluginBundle })
        .catch(error => { pluginsReady = undefined; throw error; });
    registerAnalysis(cli, native ? { client: native, createDecoder: () => new NativeAnalysis(nativeExe!, nativeRuntime!, nativeArgs),
        openFrames: (input, signal) => FrameService.open(nativeExe!, ['frame-service'], input, signal), modelRoot: bundledRoot, storeRoot: root, ensurePlugins, legacy: !!legacyService } : undefined);
    const activeLeases = new Map<string, number>();
    const owners = new Set<number>();
    const transfers = new DesktopTransfers();
    const catalogSource = process.env.CVVAL_MODEL_CATALOG_URL;
    const nativeStore = native ? {
        install(source: string, _kind: 'folder' | 'zip', expected?: { id: string; version: string }, transfer?: ModelTransfer) {
            transfer?.signal?.throwIfAborted();
            transfer?.onProgress?.({ phase: 'installing', received: 0 });
            return native.request<InstalledModel>({ op: 'install-model', source, storeRoot: root,
                expectedId: expected?.id, expectedVersion: expected?.version }, transfer?.signal);
        },
    } : undefined;

    protocol.handle('cvval-model', async request => {
        const url = new URL(request.url);
        const file = request.method === 'GET' && store.asset(url.hostname, url.pathname.slice(1));
        if (!file) return new Response(null, {
            status: 404, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
        });
        const response = await net.fetch(pathToFileURL(file).href);
        const headers = new Headers(response.headers);
        headers.set('Access-Control-Allow-Origin', '*');
        headers.set('X-Content-Type-Options', 'nosniff');
        headers.set('Cache-Control', 'no-store');
        return new Response(response.body, { status: response.status, headers });
    });

    function mutate<T>(request: Parameters<DesktopCli['run']>[0], transfer?: Parameters<DesktopCli['run']>[1]) {
        return cli.sequence(async () => {
            if (activeLeases.size) throw new Error('Release active model leases before changing installed models');
            cli.discardAnalysisWorker();
            native?.close();
            let result: T;
            if (native && request.op === 'install') result = await nativeStore!.install(request.source, request.kind, undefined, transfer) as T;
            else if (native && request.op === 'remove') result = await native.request<T>({ op: 'remove-model', id: request.id, storeRoot: root }, transfer?.signal);
            else if (native && request.op === 'download') {
                const catalog = await modelCatalog(catalogSource, transfer?.signal);
                const entry = catalog.find(model => model.id === request.id && model.version === request.version);
                if (!entry) throw new Error('Model is unavailable in the configured catalog');
                result = await downloadModel(nativeStore!, entry, transfer) as T;
            } else result = await cli.run<T>(request, transfer);
            store = new ModelStore(root);
            return result;
        });
    }

    ipcMain.handle(modelChannels.modelsList, () => cli.sequence(() => native ? native.request({ op: 'list-models', storeRoot: root }) : cli.run({ op: 'list' })));
    ipcMain.handle(modelChannels.modelsCatalog, () => modelCatalog(catalogSource));
    ipcMain.on(modelChannels.modelsCancel, (event, requestId: string) => transfers.cancel(event.sender, requestId));
    ipcMain.handle(modelChannels.modelsDownload, (event, id: string, version: string, requestId?: string) =>
        transfers.run(event.sender, requestId, transfer => mutate({ op: 'download', id, version }, transfer)));
    ipcMain.handle(modelChannels.modelsRemove, (_event, id: string) => mutate({ op: 'remove', id }));
    ipcMain.handle(modelChannels.modelsImport, (event, kind: 'folder' | 'zip', requestId?: string) =>
        transfers.run(event.sender, requestId, async transfer => {
            if (kind !== 'folder' && kind !== 'zip') throw new Error('Unsupported model package source');
            const window = BrowserWindow.fromWebContents(event.sender);
            if (!window) throw new Error('No window for the model import dialog');
            const result = await dialog.showOpenDialog(window, kind === 'folder'
                ? { properties: ['openDirectory'] }
                : { properties: ['openFile'], filters: [{ name: 'Model package', extensions: ['zip'] }] });
            return result.canceled ? null : mutate({ op: 'install', source: result.filePaths[0], kind }, transfer);
        }));
    ipcMain.handle(modelChannels.modelsAcquire, async (event, id: string) => {
        const owner = event.sender.id;
        if (!owners.has(owner)) {
            owners.add(owner);
            event.sender.once('destroyed', () => {
                owners.delete(owner);
                void cli.sequence(async () => {
                    for (const [token, sender] of activeLeases) if (sender === owner) activeLeases.delete(token);
                    await store.releaseOwner(owner);
                }).catch(console.error);
            });
        }
        return cli.sequence(async () => {
            if (event.sender.isDestroyed()) return null;
            const lease = await store.acquire(id, owner);
            if (lease) activeLeases.set(lease.token, owner);
            return lease;
        });
    });
    ipcMain.handle(modelChannels.modelsRelease, (event, token: string) => cli.sequence(async () => {
        if (activeLeases.get(token) !== event.sender.id) return;
        await store.release(token, event.sender.id);
        activeLeases.delete(token);
    }));

    ipcMain.handle(modelChannels.pluginsRunMissing, async ({ sender }, input: string, fps: number, disabledPlugins: string[], plugins: string[] = []) => {
        if (!native) throw new Error('Native plugin service is unavailable');
        if (typeof input !== 'string' || !Array.isArray(disabledPlugins) || !Array.isArray(plugins) ||
            [...disabledPlugins, ...plugins].some(id => typeof id !== 'string')) throw new Error('Invalid saved plugin request');
        const result = await readPipelineResult(input);
        const controller = new AbortController();
        const abort = () => controller.abort();
        sender.once('destroyed', abort);
        let directory: string | undefined;
        try {
            directory = await mkdtemp(join(tmpdir(), 'cvval-saved-result-'));
            const source = join(directory, 'result.json');
            await writeFile(source, JSON.stringify(result), { signal: controller.signal });
            return await cli.sequence(async () => {
                controller.signal.throwIfAborted();
                await ensurePlugins();
                return native.request({ op: 'run-missing-plugins', storeRoot: root, source, fps, plugins, disabledPlugins },
                    controller.signal, undefined, undefined, (id, state) => {
                        if (!sender.isDestroyed()) sender.send('analysis:plugin-status', { id, state });
                    });
            });
        } finally {
            sender.removeListener('destroyed', abort);
            if (directory) await rm(directory, { recursive: true, force: true });
        }
    });
    ipcMain.handle(modelChannels.pluginsList, () => {
        if (!native) throw new Error('Native plugin service is unavailable');
        return cli.sequence(() => native.request({ op: 'list-plugins', storeRoot: root }));
    });
    ipcMain.handle(modelChannels.pluginsImport, async (event, sessionId?: string) => {
        if (!native) throw new Error('Native plugin service is unavailable');
        const window = BrowserWindow.fromWebContents(event.sender);
        if (!window) throw new Error('No window for the plugin import dialog');
        const result = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: 'Wasm plugin', extensions: ['zip'] }] });
        if (result.canceled) return null;
        return cli.sequence(() => native!.request({ op: 'install-plugin', source: result.filePaths[0], storeRoot: root, sessionId }, undefined,
            undefined, undefined, (id, state) => { if (!event.sender.isDestroyed()) event.sender.send('analysis:plugin-status', { id, state }); }));
    });
    ipcMain.handle(modelChannels.pluginsRemove, (_event, id: string, sessionId?: string) => {
        if (!native || typeof id !== 'string') throw new Error('Invalid plugin request');
        return cli.sequence(() => native.request({ op: 'remove-plugin', id, storeRoot: root, sessionId }));
    });
}
