import type { PackageManifest } from '../../../../../backend/javascript/models/shared/contract';

export interface StoredModel {
    generation: string;
    backend: 'opfs' | 'idb' | 'mobile';
    manifest: PackageManifest;
}

let connection: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
    return connection ??= new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('cvval-models', 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore('models', { keyPath: 'manifest.id' });
            request.result.createObjectStore('files');
            request.result.createObjectStore('settings');
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const database = request.result;
            database.onversionchange = () => {
                database.close();
                connection = undefined;
            };
            resolve(database);
        };
    }).catch(error => {
        connection = undefined;
        throw error;
    });
}

export async function databaseRequest<T>(
    name: 'models' | 'files' | 'settings',
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(name, mode);
        const request = run(transaction.objectStore(name));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error ?? request.error ?? new Error('Model database transaction aborted'));
    });
}

export const findModel = (id: string): Promise<StoredModel | undefined> =>
    databaseRequest('models', 'readonly', store => store.get(id));
export const listStoredModels = (): Promise<StoredModel[]> =>
    databaseRequest('models', 'readonly', store => store.getAll());
export const saveModel = (entry: StoredModel) =>
    databaseRequest('models', 'readwrite', store => store.put(entry));
export const forgetModel = (id: string) =>
    databaseRequest('models', 'readwrite', store => store.delete(id));
