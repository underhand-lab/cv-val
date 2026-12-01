import { registerAnalysis } from '../analysis';
import { DesktopCli } from '../desktop-cli';
import { app, BrowserWindow, dialog, ipcMain, net, protocol } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { modelCatalog } from './catalog-download';
import { ModelStore } from './store';
import { DesktopTransfers } from './transfers';

protocol.registerSchemesAsPrivileged([{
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
    app.once('will-quit', () => cli.discardAnalysisWorker());
    registerAnalysis(cli);
    const activeLeases = new Map<string, number>();
    const owners = new Set<number>();
    const transfers = new DesktopTransfers();
    const catalogSource = process.env.CVVAL_MODEL_CATALOG_URL;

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
            const result = await cli.run<T>(request, transfer);
            store = new ModelStore(root);
            return result;
        });
    }

    ipcMain.handle('models:list', () => cli.sequence(() => cli.run({ op: 'list' })));
    ipcMain.handle('models:catalog', () => modelCatalog(catalogSource));
    ipcMain.on('models:cancel', (event, requestId: string) => transfers.cancel(event.sender, requestId));
    ipcMain.handle('models:download', (event, id: string, version: string, requestId?: string) =>
        transfers.run(event.sender, requestId, transfer => mutate({ op: 'download', id, version }, transfer)));
    ipcMain.handle('models:remove', (_event, id: string) => mutate({ op: 'remove', id }));
    ipcMain.handle('models:import', (event, kind: 'folder' | 'zip', requestId?: string) =>
        transfers.run(event.sender, requestId, async transfer => {
            if (kind !== 'folder' && kind !== 'zip') throw new Error('Unsupported model package source');
            const window = BrowserWindow.fromWebContents(event.sender);
            if (!window) throw new Error('No window for the model import dialog');
            const result = await dialog.showOpenDialog(window, kind === 'folder'
                ? { properties: ['openDirectory'] }
                : { properties: ['openFile'], filters: [{ name: 'Model package', extensions: ['zip'] }] });
            return result.canceled ? null : mutate({ op: 'install', source: result.filePaths[0], kind }, transfer);
        }));
    ipcMain.handle('models:acquire', async (event, id: string) => {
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
    ipcMain.handle('models:release', (event, token: string) => cli.sequence(async () => {
        if (activeLeases.get(token) !== event.sender.id) return;
        await store.release(token, event.sender.id);
        activeLeases.delete(token);
    }));
}
