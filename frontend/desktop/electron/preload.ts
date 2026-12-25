import { workspaceFileChannel, type DesktopWorkspaceFiles } from '../../shared/shared/workspace-files';
import type { VideoArguments, VideoEvents, VideoReply, VideoRequest } from './video-ipc';
import { videoIpc } from './video-ipc';
import { modelChannels } from './models/channels';
import { compatIpc, type SaveCompatibilityArgs } from './compat-ipc';
import { contextBridge, ipcRenderer, webUtils } from "electron";
import { electronAPI } from "@electron-toolkit/preload";

import type { DesktopModels, DesktopPlugins, ModelProgress } from '../../../backend/javascript/models/shared/contract';

const models: DesktopModels = {
  list: () => ipcRenderer.invoke(modelChannels.modelsList),
  importPackage: (kind, requestId) => ipcRenderer.invoke(modelChannels.modelsImport, kind, requestId),
  catalog: () => ipcRenderer.invoke(modelChannels.modelsCatalog),
  download: (id, version, requestId) => ipcRenderer.invoke(modelChannels.modelsDownload, id, version, requestId),
  remove: id => ipcRenderer.invoke(modelChannels.modelsRemove, id),
  acquire: id => ipcRenderer.invoke(modelChannels.modelsAcquire, id),
  onProgress(requestId, listener) {
    const receive = (_event: Electron.IpcRendererEvent, id: string, progress: ModelProgress) => {
      if (id === requestId) listener(progress);
    };
    ipcRenderer.on(modelChannels.modelsProgress, receive);
    return () => { ipcRenderer.removeListener(modelChannels.modelsProgress, receive); };
  },
  cancelTransfer: requestId => ipcRenderer.send(modelChannels.modelsCancel, requestId),
  release: token => ipcRenderer.invoke(modelChannels.modelsRelease, token),
};
const plugins: DesktopPlugins = {
  list: () => ipcRenderer.invoke(modelChannels.pluginsList),
  runMissing: (result, fps, disabled, requested) => ipcRenderer.invoke(modelChannels.pluginsRunMissing, result, fps, disabled, requested),
  importPackage: sessionId => ipcRenderer.invoke(modelChannels.pluginsImport, sessionId),
  remove: (id, sessionId) => ipcRenderer.invoke(modelChannels.pluginsRemove, id, sessionId),
};
async function videoSource(file: Blob) {
  return webUtils.getPathForFile(file as File) || new Uint8Array(await file.arrayBuffer());
}

function invokeVideo<K extends VideoRequest>(channel: K, ...args: VideoArguments<K>): Promise<VideoReply<K>> {
  return ipcRenderer.invoke(channel, ...args);
}

function onVideo<K extends keyof VideoEvents>(channel: K, listener: (data: VideoEvents[K]) => void) {
  const receive = (_event: Electron.IpcRendererEvent, data: VideoEvents[K]) => listener(data);
  ipcRenderer.on(channel, receive);
  return () => ipcRenderer.removeListener(channel, receive);
}

const video = {
  open: async (file: Blob) => invokeVideo(videoIpc.open, await videoSource(file)),
  wait: (id: string) => invokeVideo(videoIpc.wait, id),
  info: (id: string) => invokeVideo(videoIpc.info, id),
  onUpdate: (listener: (info: VideoEvents[typeof videoIpc.update]) => void) => onVideo(videoIpc.update, listener),
  frameTime: (id: string, index: number) => invokeVideo(videoIpc.frameTime, id, index),
  close: (id: string) => ipcRenderer.send(videoIpc.close, id),
  cancelFrame: (id: string, request: string) => ipcRenderer.send(videoIpc.cancelFrame, id, request),
  cancel: () => ipcRenderer.send(videoIpc.cancel),
};
const analysis = {
  runSession: (id: string, type: string, model: string, disabledPlugins?: readonly string[]) =>
    invokeVideo(videoIpc.run, { sessionId: id }, type, model, disabledPlugins),
  async run(file: File | Blob, type: string, model: string) {
    return invokeVideo(videoIpc.run, await videoSource(file), type, model);
  },
  cancel: () => ipcRenderer.send(videoIpc.cancelAnalysis),
  onProgress: (listener: (current: number) => void) => onVideo(videoIpc.progress, listener),
  onPluginStatus: (listener: (status: VideoEvents[typeof videoIpc.pluginStatus]) => void) => onVideo(videoIpc.pluginStatus, listener),
};
const compat = {
  open: async (file: File, sourcePath?: string) => ipcRenderer.invoke(compatIpc.open, file.name, sourcePath || await videoSource(file)),
  pipeline: (id: string) => ipcRenderer.invoke(compatIpc.pipeline, id),
  read: (id: string, index: number) => ipcRenderer.invoke(compatIpc.read, id, index),
  close: (id: string) => ipcRenderer.send(compatIpc.close, id),
  save: (...args: SaveCompatibilityArgs): Promise<void> => ipcRenderer.invoke(compatIpc.save, ...args),
};
const workspaceFiles: DesktopWorkspaceFiles = {
  pathForFile: file => webUtils.getPathForFile(file),
  resolveFile: (path, relativeTo) => ipcRenderer.invoke(workspaceFileChannel, path, relativeTo),
  openVideo: path => invokeVideo(videoIpc.open, path),
};
const api = { models, plugins, analysis, video, compat, workspaceFiles };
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
