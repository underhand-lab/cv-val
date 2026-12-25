import { open } from 'node:fs/promises';
import { readCachedFrame, type FrameCache, type VideoSessionMetadata } from '../../../backend/javascript/packages/cv-val/cli/native/frame-cache';
import type { FrameService } from './frame-service';

/**
 * Frames of one open video: from the disk cache once saved, otherwise decoded on demand.
 * `complete` means that saving has ended, `unsaved` that the video is too long to be saved at all.
 */
export class SessionFrames {
  complete = false;
  unsaved = false;
  error?: string;
  private cache?: FrameCache;
  private service?: FrameService;
  private changed = Promise.withResolvers<void>();

  get saved() { return this.cache?.video.frameCount ?? 0; }

  get savedCache() {
    if (!this.cache || !this.complete || this.error) throw new Error(this.error ?? 'Video frames are not saved');
    return this.cache;
  }

  get video(): VideoSessionMetadata {
    const live = this.live;
    const finished = this.complete && !(this.serviceOnly && live);
    const video = this.cache?.video ?? { ...this.service!.video,
      backend: 'ffmpeg' as const, decodingDevice: 'cpu' as const, decodingOutput: 'rgb24-cache' as const };
    return { ...video, frameCount: finished ? this.saved : Math.max(this.saved, this.service?.video.frameCount ?? 0) };
  }

  /** No saved frames can be relied on any more. */
  private get serviceOnly() { return this.unsaved || this.error !== undefined; }

  private get live() { return this.service && !this.service.closed ? this.service : undefined; }

  private notify() {
    this.changed.resolve();
    this.changed = Promise.withResolvers<void>();
  }

  /** Ignored when every frame is on disk already. */
  attach(service: FrameService) {
    if (this.complete && !this.serviceOnly) { service.close(); return; }
    this.service = service;
    if (this.serviceOnly) this.cache = undefined;
    this.notify();
  }

  publish(cache: FrameCache) {
    this.cache = cache;
    this.notify();
  }

  progress(count: number) {
    if (this.cache) this.cache.video.frameCount = count;
    this.notify();
  }

  finish(cache: FrameCache) {
    this.cache = cache;
    this.complete = true;
    this.service?.close();
    this.notify();
  }

  /** The service keeps providing every frame. */
  skipSaving() {
    this.unsaved = true;
    this.complete = true;
    this.cache = undefined;
    this.notify();
  }

  fail(error: unknown) {
    this.error = error instanceof Error ? error.message : String(error);
    this.complete = true;
    // The partly written cache is removed, so the service has to provide every frame.
    if (this.live) this.cache = undefined;
    this.notify();
  }

  async read(index: number, signal: AbortSignal): Promise<Uint8Array> {
    while (true) {
      signal.throwIfAborted();
      const live = this.live;
      if (index < this.saved) {
        const { width, height } = this.cache!.video;
        try { return (await this.readDisk('', [index], width * height * 3))[0]; }
        catch (error) { if (!this.serviceOnly || !this.live) throw error; }
      } else if (live) {
        try {
          const pixels = await this.decode(live, index, signal);
          if (pixels) return pixels;
        } catch (error) { if (!live.closed) throw error; }
      } else await this.next();
    }
  }

  /** Returns nothing once saving has reached the frame first. */
  private async decode(service: FrameService, index: number, signal: AbortSignal) {
    const saved = new AbortController();
    const frame = service.frame(index, AbortSignal.any([signal, saved.signal]));
    frame.then(() => this.notify(), () => {});
    while (index >= this.saved) {
      const pixels = await Promise.race([frame, this.changed.promise]);
      if (pixels) return pixels;
    }
    saved.abort();
  }

  /** Seconds since the first frame. */
  async time(index: number, signal: AbortSignal): Promise<number> {
    while (index > 0) {
      signal.throwIfAborted();
      if (index < this.saved) {
        const [first, current] = await this.readDisk('.pts', [0, index], 8);
        return (Buffer.from(current).readDoubleLE() - Buffer.from(first).readDoubleLE()) / 1000;
      }
      const time = this.live?.time(index);
      if (time !== undefined) return time;
      await this.next();
    }
    return 0;
  }

  private next() {
    if (this.complete && !this.live) throw new Error(this.error ?? 'Video frame is unavailable');
    return this.changed.promise;
  }

  private async readDisk(suffix: string, indexes: number[], size: number) {
    const path = this.cache!.file;
    // Saving renames the cache when it finishes.
    await using file = await open(path + suffix, 'r').catch(async error => {
      if (error.code !== 'ENOENT') throw error;
      while (!this.complete) await this.changed.promise;
      if (this.error || !this.cache || this.cache.file === path) throw error;
      return open(this.cache.file + suffix, 'r');
    });
    return Promise.all(indexes.map(async index => {
      const bytes = new Uint8Array(size);
      await readCachedFrame(file, bytes, index);
      return bytes;
    }));
  }
}
