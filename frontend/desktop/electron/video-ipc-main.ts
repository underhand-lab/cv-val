import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron';
import type { VideoArguments, VideoEvents, VideoReply, VideoRequest } from './video-ipc';

export function handleVideoRequest<K extends VideoRequest>(channel: K,
  handler: (event: IpcMainInvokeEvent, ...args: VideoArguments<K>) => VideoReply<K> | Promise<VideoReply<K>>) {
  ipcMain.handle(channel, handler);
}

export function sendVideoEvent<K extends keyof VideoEvents>(sender: WebContents, channel: K, data: VideoEvents[K]) {
  sender.send(channel, data);
}
