import { contextBridge, ipcRenderer, webUtils } from "electron";
import { electronAPI } from "@electron-toolkit/preload";

import type { DesktopModels, ModelProgress } from '../../shared/shared/models/contract';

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
async function videoSource(file: Blob) {
  return webUtils.getPathForFile(file as File) || new Uint8Array(await file.arrayBuffer());
}

const video = {
  open: async (file: Blob) => ipcRenderer.invoke('video:open', await videoSource(file)),
  wait: (id: string) => ipcRenderer.invoke('video:wait', id),
  info: (id: string) => ipcRenderer.invoke('video:info', id),
  onUpdate(listener: (info: unknown) => void) {
    const receive = (_event: Electron.IpcRendererEvent, info: unknown) => listener(info);
    ipcRenderer.on('video:update', receive);
    return () => ipcRenderer.removeListener('video:update', receive);
  },
  frame: (id: string, index: number) => ipcRenderer.invoke('video:frame', id, index),
  close: (id: string) => ipcRenderer.send('video:close', id),
  cancel: () => ipcRenderer.send('video:cancel'),
};
const analysis = {
  runSession: (id: string, type: string, model: string) => ipcRenderer.invoke('analysis:run', { sessionId: id }, type, model),
  async run(file: File | Blob, type: string, model: string) {
    return ipcRenderer.invoke('analysis:run', await videoSource(file), type, model);
  },
  cancel: () => ipcRenderer.send('analysis:cancel'),
  onProgress(listener: (current: number) => void) {
    const receive = (_event: Electron.IpcRendererEvent, current: number) => listener(current);
    ipcRenderer.on('analysis:progress', receive);
    return () => ipcRenderer.removeListener('analysis:progress', receive);
  },
};
const api = { models, analysis, video };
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