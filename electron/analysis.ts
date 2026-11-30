import { app, ipcMain } from 'electron';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DesktopCli } from './desktop-cli';

export function registerAnalysis(cli: DesktopCli) {
  const jobs = new Map<number, AbortController>();
  ipcMain.on('analysis:cancel', event => jobs.get(event.sender.id)?.abort());
  ipcMain.handle('analysis:run', async (event, input: string | Uint8Array, type: 'pose' | 'ball' | 'bat', model: string) => {
    if (!['pose', 'ball', 'bat'].includes(type) || typeof model !== 'string') throw new Error('Invalid analysis request');
    if (typeof input !== 'string' && !(input instanceof Uint8Array)) throw new Error('Invalid video input');
    const sender = event.sender;
    if (jobs.has(sender.id)) throw new Error('Analysis is already running');
    const controller = new AbortController();
    const cancel = () => controller.abort();
    jobs.set(sender.id, controller);
    sender.once('destroyed', cancel);
    let temporary: string | undefined;
    try {
      let inputPath: string;
      if (typeof input === 'string') {
        if (!path.isAbsolute(input)) throw new Error('Expected an absolute video path');
        inputPath = input;
      } else {
        temporary = await mkdtemp(path.join(tmpdir(), 'cv-val-video-'));
        inputPath = path.join(temporary, 'video');
        await writeFile(inputPath, input);
      }
      const modelRoot = app.isPackaged
        ? path.join(import.meta.dirname, '../renderer/external/models')
        : path.join(app.getAppPath(), 'public/external/models');
      const progress = (current: number) => { if (!sender.isDestroyed()) sender.send('analysis:progress', current); };
      return await cli.sequence(() => cli.run(
        { op: 'analyze', input: inputPath, type, model, modelRoot }, { signal: controller.signal }, progress,
      ));
    } finally {
      jobs.delete(sender.id);
      sender.removeListener('destroyed', cancel);
      if (temporary) await rm(temporary, { recursive: true, force: true });
    }
  });
}
