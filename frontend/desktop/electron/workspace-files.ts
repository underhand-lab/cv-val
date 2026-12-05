import { BrowserWindow, ipcMain } from 'electron';
import { open, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, resolve } from 'node:path';
import { PIPELINE_RESULT_LIMIT } from '../../../backend/javascript/models/pipeline/result';
import { workspaceFileChannel } from '../../shared/shared/workspace-files';

export function registerWorkspaceFiles() {
    ipcMain.handle(workspaceFileChannel, async (event, input: unknown, relativeTo: unknown) => {
        if (!BrowserWindow.fromWebContents(event.sender) || typeof input !== 'string' || !input.trim()) {
            throw new Error('Invalid workspace file path');
        }
        const base = typeof relativeTo === 'string' && isAbsolute(relativeTo) ? relativeTo : undefined;
        const path = isAbsolute(input) ? resolve(input) : base && resolve(dirname(base), input);
        if (!path) throw new Error('Open a local file first, or use an absolute path');
        const name = basename(path);
        if (!/\.(cvval|cvp|cvbl|cvbt|mp4|mov|avi|mkv|webm|pipeline\.json)$/i.test(name)) {
            throw new Error('Unsupported workspace file type');
        }
        const metadata = await stat(path);
        if (!metadata.isFile()) throw new Error('Workspace path must point to a file');
        if (!name.toLowerCase().endsWith('.pipeline.json')) return { name, path };

        if (metadata.size > PIPELINE_RESULT_LIMIT) throw new Error('Pipeline result exceeds size limit');
        const file = await open(path, 'r');
        try {
            const content = new Uint8Array(metadata.size);
            const { bytesRead } = await file.read(content, 0, content.length, 0);
            if (bytesRead !== metadata.size || (await file.stat()).size !== metadata.size) {
                throw new Error('Pipeline result changed while opening');
            }
            return { name, path, content };
        } finally {
            await file.close();
        }
    });
}
