import { videoIpc } from './video-ipc';
import { compatIpc, type SaveCompatibilityArgs } from './compat-ipc';
import { app, BrowserWindow, dialog, ipcMain, type WebContents } from 'electron';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { cacheAnalysis, saveAnalysis, type AnalysisCache } from '../../../backend/javascript/packages/cv-val/compat/session';
import { readPipelineResult } from '@backend/pipeline/result';
import { legacyTypes } from '../../../backend/javascript/packages/cv-val/compat/format';

type Video = { id: string };

export function registerCompatibilitySessions<V extends Video>(
    openVideo: (sender: WebContents, source: string) => Promise<V>,
    waitVideo: (owner: number, id: string) => Promise<V>,
    closeVideo: (owner: number, id?: string) => void,
) {
    const root = path.join(app.getPath('userData'), 'analysis-cache', String(process.pid));
    const sessions = new Map<number, {
        id: string; cache: AnalysisCache; controller: AbortController; sourcePath?: string; videoId?: string;
    }>();
    const opening = new Map<number, AbortController>();
    const registered = new WeakSet<WebContents>();

    async function close(owner: number, id?: string) {
        const session = sessions.get(owner);
        if (!session || (id && session.id !== id)) return;
        sessions.delete(owner);
        session.controller.abort();
        if (session.videoId) closeVideo(owner, session.videoId);
        await session.cache.close();
    }

    function get(owner: number, id: string) {
        const session = sessions.get(owner);
        if (!session || session.id !== id) throw new Error('Analysis session is closed');
        return session;
    }

    ipcMain.handle(compatIpc.open, async ({ sender }, name: string, source: string | Uint8Array) => {
        if (typeof name !== 'string' || (typeof source === 'string' ? !path.isAbsolute(source) : !(source instanceof Uint8Array))) {
            throw new Error('Invalid analysis source');
        }
        if (typeof source === 'string' && path.extname(source).toLowerCase() !== path.extname(name).toLowerCase()) {
            throw new Error('Analysis source extension does not match');
        }
        const owner = sender.id;
        if (opening.has(owner)) throw new Error('Analysis file is already opening');
        const controller = new AbortController();
        opening.set(owner, controller);
        if (!registered.has(sender)) {
            registered.add(sender);
            sender.once('destroyed', () => {
                opening.get(owner)?.abort();
                void close(owner).catch(console.error);
            });
        }
        let cache: AnalysisCache | undefined;
        let video: V | undefined;
        try {
            const sourcePath = typeof source === 'string' ? await realpath(source) : undefined;
            cache = await cacheAnalysis(root, name, source, controller.signal);
            await close(owner);
            if (cache.videoPaths[0]) {
                controller.signal.throwIfAborted();
                const initial = await openVideo(sender, cache.videoPaths[0]);
                video = initial;
                controller.signal.throwIfAborted();
                const cancelVideo = () => closeVideo(owner, initial.id);
                controller.signal.addEventListener('abort', cancelVideo, { once: true });
                try { video = await waitVideo(owner, initial.id); }
                finally { controller.signal.removeEventListener('abort', cancelVideo); }
            }
            controller.signal.throwIfAborted();
            const id = randomUUID();
            sessions.set(owner, { id, cache, controller, sourcePath, videoId: video?.id });
            return { id, video, entries: cache.entries, header: cache.header };
        } catch (error) {
            if (video) closeVideo(owner, video.id);
            await cache?.close();
            throw error;
        } finally {
            opening.delete(owner);
        }
    });

    ipcMain.handle(compatIpc.read, ({ sender }, id: string, index: number) => get(sender.id, id).cache.read(index));
    ipcMain.handle(compatIpc.pipeline, ({ sender }, id: string) => {
        const source = get(sender.id, id).cache.pipelinePath;
        return source ? readFile(source, 'utf8') : undefined;
    });
    ipcMain.on(compatIpc.close, ({ sender }, id: string) => void close(sender.id, id).catch(console.error));
    ipcMain.on(videoIpc.cancel, ({ sender }) => opening.get(sender.id)?.abort());
    ipcMain.handle(compatIpc.save, async ({ sender }, ...args: SaveCompatibilityArgs) => {
        const [id, name, header, analyses, pipelineResult] = args;
        const session = get(sender.id, id);
        const window = BrowserWindow.fromWebContents(sender);
        if (!window || typeof name !== 'string' || !Array.isArray(analyses) ||
            analyses.some(entry => typeof entry?.type !== 'string' || !(entry.bytes instanceof Uint8Array))) {
            throw new Error('Invalid analysis export');
        }
        const suffix = Object.entries(legacyTypes).find(([, type]) => type === session.cache.type)?.[0] ?? '.cvval';
        const suggested = path.basename(name) + suffix;
        const { canceled, filePath } = await dialog.showSaveDialog(window, {
            defaultPath: suggested, filters: [{ name: 'CV-Val', extensions: [suffix.slice(1)] }],
        });
        if (canceled || !filePath) return;
        if (path.extname(filePath).toLowerCase() !== suffix) throw new Error(`Choose a ${suffix} file`);
        if (session.sourcePath) {
            const [sourceStat, outputStat] = await Promise.all([
                stat(session.sourcePath).catch(() => undefined), stat(filePath).catch(() => undefined),
            ]);
            if (filePath === session.sourcePath || (sourceStat && outputStat &&
                sourceStat.dev === outputStat.dev && sourceStat.ino === outputStat.ino)) {
                throw new Error('Choose a different path to preserve the source file');
            }
        }
        if (pipelineResult !== undefined) {
            if (typeof pipelineResult !== 'string') throw new Error('Invalid saved pipeline result');
            await readPipelineResult(pipelineResult);
        }
        await saveAnalysis(session.cache, filePath, header, analyses, session.controller.signal, pipelineResult);
    });
    app.once('will-quit', () => {
        for (const controller of opening.values()) controller.abort();
        for (const session of sessions.values()) session.controller.abort();
        try { rmSync(root, { recursive: true, force: true }); }
        catch (error) { console.error(error); }
    });
}
