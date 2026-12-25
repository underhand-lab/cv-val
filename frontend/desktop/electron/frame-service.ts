import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

const maxFrameBytes = 64 * 1024 * 1024;
const maxHeaderBytes = 64 * 1024;

export interface ServiceVideo { width: number; height: number; fps: number; duration: number; frameCount: number }
interface Reply { kind: string; id: number | null; message?: string; index?: number; timestampMs?: number; bytes?: number; video?: ServiceVideo }
interface Job { index: number; resolve(pixels: Uint8Array): void; reject(error: Error): void }

/** Client for `cvval-cli frame-service`, which decodes single frames of one video on demand. */
export class FrameService {
  video!: ServiceVideo;
  closed = false;
  readonly exited: Promise<void>;
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly opening = Promise.withResolvers<void>();
  private readonly times = new Map<number, number>();
  private readonly waiting: Job[] = [];
  /** The last request sent. Its job is cleared once nobody needs the frame any more. */
  private active?: { id: number; job?: Job };
  private lastId = 0;
  private header: Buffer[] = [];
  private headerBytes = 0;
  private body?: { reply: Reply; pixels: Uint8Array; received: number };
  private log = '';

  private constructor(executable: string, args: string[], input: string) {
    this.child = spawn(executable, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    this.exited = new Promise(resolve => {
      this.child.once('close', code => {
        this.stop(new Error(this.log.trim() || `Frame service exited (${code})`));
        resolve();
      });
    });
    this.child.once('error', error => this.stop(error));
    this.child.stdin.on('error', error => this.stop(error));
    this.child.stderr.on('data', chunk => { this.log = (this.log + String(chunk)).slice(-4096); });
    this.child.stdout.on('data', (chunk: Buffer) => {
      try { this.receive(chunk); } catch (error) { this.stop(error as Error); }
    });
    this.send({ op: 'open', id: 0, input });
  }

  static async open(executable: string, args: string[], input: string, signal: AbortSignal) {
    signal.throwIfAborted();
    const service = new FrameService(executable, args, input);
    const abort = () => service.close();
    signal.addEventListener('abort', abort, { once: true });
    try {
      await service.opening.promise;
      return service;
    } catch (error) {
      signal.removeEventListener('abort', abort);
      service.close();
      throw error;
    }
  }

  frame(index: number, signal?: AbortSignal): Promise<Uint8Array> {
    if (this.closed) return Promise.reject(new Error('Frame service is closed'));
    if (signal?.aborted) return Promise.reject(signal.reason);
    return new Promise((resolve, reject) => {
      const done = () => signal?.removeEventListener('abort', cancel);
      const job: Job = {
        index,
        resolve: pixels => { done(); resolve(pixels); },
        reject: error => { done(); reject(error); },
      };
      const cancel = () => {
        const position = this.waiting.indexOf(job);
        if (position >= 0) this.waiting.splice(position, 1);
        else if (this.active?.job === job) this.active.job = undefined;
        job.reject(signal!.reason);
        this.next();
      };
      signal?.addEventListener('abort', cancel, { once: true });
      this.waiting.push(job);
      this.next();
    });
  }

  /** Seconds since the first frame, once both frames have been decoded. */
  time(index: number): number | undefined {
    const [first, current] = [this.times.get(0), this.times.get(index)];
    return first === undefined || current === undefined ? undefined : (current - first) / 1000;
  }

  close() { this.stop(new Error('Frame service is closed')); }

  private stop(error: Error) {
    if (this.closed) return;
    this.closed = true;
    this.opening.reject(error);
    this.active?.job?.reject(error);
    this.active = undefined;
    for (const job of this.waiting.splice(0)) job.reject(error);
    this.body = undefined;
    if (this.child.exitCode !== null || this.child.signalCode !== null) return;
    const timer = setTimeout(() => this.child.kill(), 5_000);
    timer.unref();
    this.child.once('close', () => clearTimeout(timer));
    this.child.stdin.end();
  }

  private send(request: Record<string, unknown>) { this.child.stdin.write(JSON.stringify(request) + '\n'); }

  /** A newer request replaces the previous one in the service, so wanted frames are sent one by one. */
  private next() {
    if (this.closed || this.active?.job) return;
    const job = this.waiting.shift();
    if (!job) return;
    this.active = { id: ++this.lastId, job };
    this.send({ op: 'frame', id: this.active.id, index: job.index });
  }

  private receive(chunk: Buffer) {
    while (chunk.length && !this.closed) {
      if (this.body) {
        const part = chunk.subarray(0, this.body.pixels.length - this.body.received);
        this.body.pixels.set(part, this.body.received);
        this.body.received += part.length;
        chunk = chunk.subarray(part.length);
        if (this.body.received === this.body.pixels.length) {
          const { reply, pixels } = this.body;
          this.body = undefined;
          this.answer(reply, pixels);
        }
        continue;
      }
      const end = chunk.indexOf(10);
      const part = end < 0 ? chunk : chunk.subarray(0, end);
      this.headerBytes += part.length;
      if (this.headerBytes > maxHeaderBytes) throw new Error('Invalid frame service response');
      this.header.push(part);
      if (end < 0) return;
      chunk = chunk.subarray(end + 1);
      const reply = JSON.parse(Buffer.concat(this.header).toString()) as Reply;
      this.header = [];
      this.headerBytes = 0;
      if (reply.kind !== 'frame') { this.answer(reply); continue; }
      const { bytes = 0 } = reply;
      if (bytes !== this.video.width * this.video.height * 3 || bytes <= 0 || bytes > maxFrameBytes) {
        throw new Error('Invalid frame service response');
      }
      this.body = { reply, pixels: new Uint8Array(bytes), received: 0 };
    }
  }

  private answer(reply: Reply, pixels?: Uint8Array) {
    if (reply.kind === 'opened' && reply.video) {
      this.video = reply.video;
      this.opening.resolve();
      return;
    }
    if (reply.kind === 'error' && reply.id === 0) {
      this.stop(new Error(reply.message));
      return;
    }
    if (pixels && reply.index !== undefined && reply.timestampMs !== undefined) this.times.set(reply.index, reply.timestampMs);
    if (reply.id !== this.active?.id) return;
    const job = this.active?.job;
    this.active = undefined;
    if (pixels) job?.resolve(pixels);
    else job?.reject(new Error(reply.message ?? 'Video frame is unavailable'));
    this.next();
  }
}
