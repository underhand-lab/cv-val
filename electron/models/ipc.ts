import { app, BrowserWindow, dialog, ipcMain, net, protocol } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { modelCatalog, downloadModel } from './catalog-download';
import { ModelStore } from './store';
import { DesktopTransfers } from './transfers';

protocol.registerSchemesAsPrivileged([{
    scheme: 'cvval-model',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}]);

export function registerModelStorage(): void {
    const store = new ModelStore(join(app.getPath('userData'), 'models'));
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

    ipcMain.handle('models:list', () => store.list());
    ipcMain.handle('models:catalog', () => modelCatalog(catalogSource));
    ipcMain.on('models:cancel', (event, requestId: string) => transfers.cancel(event.sender, requestId));
    ipcMain.handle('models:download', (event, id: string, version: string, requestId?: string) =>
        transfers.run(event.sender, requestId, async transfer => {
            const model = (await modelCatalog(catalogSource, transfer?.signal))
                .find(entry => entry.id === id && entry.version === version);
            if (!model) throw new Error('Model is unavailable in the configured catalog');
            return downloadModel(store, model, transfer);
        }));
    ipcMain.handle('models:remove', (_event, id: string) => store.remove(id));
    ipcMain.handle('models:import', (event, kind: 'folder' | 'zip', requestId?: string) =>
        transfers.run(event.sender, requestId, async transfer => {
            if (kind !== 'folder' && kind !== 'zip') throw new Error('Unsupported model package source');
            const window = BrowserWindow.fromWebContents(event.sender);
            if (!window) throw new Error('No window for the model import dialog');
            const result = await dialog.showOpenDialog(window, kind === 'folder'
                ? { properties: ['openDirectory'] }
                : { properties: ['openFile'], filters: [{ name: 'Model package', extensions: ['zip'] }] });
            return result.canceled ? null : store.install(result.filePaths[0], kind, undefined, transfer);
        }));
    ipcMain.handle('models:acquire', async (event, id: string) => {
        const owner = event.sender.id;
        if (!owners.has(owner)) {
            owners.add(owner);
            event.sender.once('destroyed', () => {
                owners.delete(owner);
                void store.releaseOwner(owner).catch(console.error);
            });
        }
        return store.acquire(id, owner);
    });
    ipcMain.handle('models:release', (event, token: string) => store.release(token, event.sender.id));
}
