import { contextBridge, ipcRenderer, webUtils } from "electron";
import { electronAPI } from "@electron-toolkit/preload";

import type { DesktopModels, DesktopPlugins, ModelProgress } from '../../../backend/javascript/models/shared/contract';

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
const plugins: DesktopPlugins = {
  list: () => ipcRenderer.invoke('plugins:list'),
  runMissing: (result, fps, disabled) => ipcRenderer.invoke('plugins:run-missing', result, fps, disabled),
  importPackage: sessionId => ipcRenderer.invoke('plugins:import', sessionId),
  remove: (id, sessionId) => ipcRenderer.invoke('plugins:remove', id, sessionId),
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
  frameTime: (id: string, index: number) => ipcRenderer.invoke('video:frame-time', id, index),
  close: (id: string) => ipcRenderer.send('video:close', id),
  cancel: () => ipcRenderer.send('video:cancel'),
};
const analysis = {
  runSession: (id: string, type: string, model: string, disabledPlugins?: readonly string[]) =>
    ipcRenderer.invoke('analysis:run', { sessionId: id }, type, model, disabledPlugins),
  async run(file: File | Blob, type: string, model: string) {
    return ipcRenderer.invoke('analysis:run', await videoSource(file), type, model);
  },
  cancel: () => ipcRenderer.send('analysis:cancel'),
  onProgress(listener: (current: number) => void) {
    const receive = (_event: Electron.IpcRendererEvent, current: number) => listener(current);
    ipcRenderer.on('analysis:progress', receive);
    return () => ipcRenderer.removeListener('analysis:progress', receive);
  },
  onPluginStatus(listener: (status: { id: string; state: string }) => void) {
    const receive = (_event: Electron.IpcRendererEvent, status: { id: string; state: string }) => listener(status);
    ipcRenderer.on('analysis:plugin-status', receive);
    return () => ipcRenderer.removeListener('analysis:plugin-status', receive);
  },
};
const compat = {
  open: async (file: File, sourcePath?: string) => ipcRenderer.invoke('compat:open', file.name, sourcePath || await videoSource(file)),
  pipeline: (id: string) => ipcRenderer.invoke('compat:pipeline', id),
  read: (id: string, index: number) => ipcRenderer.invoke('compat:read', id, index),
  close: (id: string) => ipcRenderer.send('compat:close', id),
  save: (id: string, ...args: unknown[]) => ipcRenderer.invoke('compat:save', id, ...args),
};
const api = { models, plugins, analysis, video, compat };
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
