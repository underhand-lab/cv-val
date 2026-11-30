import { contextBridge, ipcRenderer, webUtils } from "electron";
import { electronAPI } from "@electron-toolkit/preload";

import type { DesktopModels, ModelProgress } from '../@shared/models/contract';

const models: DesktopModels = {
  list: () => ipcRenderer.invoke('models:list'),
  importPackage: (kind, requestId) => ipcRenderer.invoke('models:import', kind, requestId),
  catalog: () => ipcRenderer.invoke('models:catalog'),
  download: (id, version, requestId) => ipcRenderer.invoke('models:download', id, version, requestId),
  remove: id => ipcRenderer.invoke('models:remove', id),
  acquire: id => ipcRenderer.invoke('models:acquire', id),
  onProgress(requestId, listener) {
    const receive = (_event: Electron.IpcRendererEvent, id: string, progress: ModelProgress) => {
      if (id === requestId) listener(progress);
    };
    ipcRenderer.on('models:progress', receive);
    return () => { ipcRenderer.removeListener('models:progress', receive); };
  },
  cancelTransfer: requestId => ipcRenderer.send('models:cancel', requestId),
  release: token => ipcRenderer.invoke('models:release', token),
};
const analysis = {
  async run(file: File | Blob, type: string, model: string) {
    const source = webUtils.getPathForFile(file as File) || new Uint8Array(await file.arrayBuffer());
    return ipcRenderer.invoke('analysis:run', source, type, model);
  },
  cancel: () => ipcRenderer.send('analysis:cancel'),
  onProgress(listener: (current: number) => void) {
    const receive = (_event: Electron.IpcRendererEvent, current: number) => listener(current);
    ipcRenderer.on('analysis:progress', receive);
    return () => ipcRenderer.removeListener('analysis:progress', receive);
  },
};
const api = { models, analysis };
// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld("electron", electronAPI);
    contextBridge.exposeInMainWorld("api", api);
  } catch (error) {
    console.error("Failed to expose Electron API in the renderer:", error);
    console.error(error);
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI;
  // @ts-ignore (define in dts)
  window.api = api;
  // @ts-ignore (define in dts)
}