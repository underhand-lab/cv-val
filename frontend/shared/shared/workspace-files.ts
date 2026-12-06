import type { VideoSessionInfo } from './video-core';

export const workspaceFileChannel = 'workspace:resolve-file';

export interface DesktopWorkspaceFiles {
    pathForFile(file: File): string;
    resolveFile(path: string, relativeTo?: string): Promise<{ name: string; path: string; content?: Uint8Array<ArrayBuffer> }>;
    openVideo(path: string): Promise<VideoSessionInfo>;
}

export function desktopWorkspaceFiles(): DesktopWorkspaceFiles | undefined {
    return (window as Window & { api?: { workspaceFiles?: DesktopWorkspaceFiles } }).api?.workspaceFiles;
}
