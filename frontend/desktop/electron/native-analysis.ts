import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface, type Interface } from 'node:readline';
import type { FrameCache } from '../../../backend/javascript/packages/cv-val/cli/native/frame-cache';
import type { PipelineManifest } from '../../../backend/javascript/models/pipeline/manifest';

type Reply = { kind: 'progress'; current: number } | { kind: 'plugin-status'; id: string; state: string } | { kind: 'video-ready'; cache: FrameCache } | { kind: 'error'; message: string } | { kind: 'result'; value: unknown };

class WebGpuAdapterUnavailable extends Error {}

export class NativeAnalysis {
  readonly profile = 'cvval-ffmpeg-rgb24-v1:0.1.0:ffmpeg-next-9.1.0';
  private child?: ChildProcessWithoutNullStreams;
  private lines?: Interface;
  private busy = false;
  private cpuOnly = false;

  constructor(private readonly executable: string, private readonly runtime: string, private readonly args: string[] = ['service']) {}

  close() {
    this.lines?.close();
    this.lines = undefined;
    this.child?.kill();
    this.child = undefined;
  }

  run(packagePath: string, cache: FrameCache, signal?: AbortSignal, progress?: (current: number) => void, manifest?: PipelineManifest): Promise<unknown> {
    return this.request({ op: 'analyze-cache', package: packagePath, cache, manifest }, signal, progress);
  }

  async request<T>(request: Record<string, unknown>, signal?: AbortSignal, progress?: (current: number) => void, ready?: (cache: FrameCache) => void,
    pluginStatus?: (id: string, state: string) => void): Promise<T> {
    signal?.throwIfAborted();
    if (this.busy) throw new Error('Analysis is already running');
    this.busy = true;
    try {
      return await this.send<T>(request, signal, progress, ready, pluginStatus);
    } catch (error) {
      if (this.cpuOnly || signal?.aborted || !(error instanceof WebGpuAdapterUnavailable)) throw error;
      this.cpuOnly = true;
      return await this.send<T>(request, signal, progress, ready, pluginStatus);
    } finally {
      this.busy = false;
    }
  }

  private send<T>(request: Record<string, unknown>, signal?: AbortSignal, progress?: (current: number) => void,
    ready?: (cache: FrameCache) => void, pluginStatus?: (id: string, state: string) => void): Promise<T> {
    const env: NodeJS.ProcessEnv = { ...process.env, CV_VAL_ORT_LIBRARY: this.runtime };
    if (this.cpuOnly) env.CVVAL_INTERNAL_ORT_CPU = '1';
    const child = this.child ?? spawn(this.executable, this.args, {
      env, stdio: ['pipe', 'pipe', 'pipe'],
    });
    if (!this.child) {
      this.child = child;
      this.lines = createInterface({ input: child.stdout });
      child.once('close', () => {
        if (this.child === child) {
          this.lines?.close();
          this.lines = undefined;
          this.child = undefined;
        }
      });
    }
    const lines = this.lines!;
    return new Promise((resolve, reject) => {
      let stderr = '';
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        settled = true;
        clearTimeout(timer);
        lines.off('line', receive);
        child.off('error', failed);
        child.off('close', closed);
        child.stdin.off('error', failed);
        child.stderr.off('data', log);
        signal?.removeEventListener('abort', cancel);
      };
      const failed = (error: Error) => {
        if (settled) return;
        cleanup();
        this.close();
        reject(signal?.aborted ? new Error('Processing cancelled') : error);
      };
      const closed = (code: number | null, exitSignal: NodeJS.Signals | null) => {
        const message = stderr.trim() || `Native analysis service exited (${exitSignal ?? code})`;
        // Only cache analysis can be replayed after ORT fails to initialize its adapter.
        const missingAdapter = request.op === 'analyze-cache'
          && stderr.includes('Failed to get a WebGPU adapter');
        failed(missingAdapter ? new WebGpuAdapterUnavailable(message) : new Error(message));
      };
      const log = (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-4096); };
      const receive = (line: string) => {
        let reply: Reply;
        try { reply = JSON.parse(line) as Reply; } catch { failed(new Error('Invalid native service response')); return; }
        if (!reply || typeof reply !== 'object') { failed(new Error('Invalid native service response')); return; }
        if (reply.kind === 'progress' && Number.isSafeInteger(reply.current) && reply.current >= 0) progress?.(reply.current);
        else if (reply.kind === 'plugin-status' && typeof reply.id === 'string' && typeof reply.state === 'string') pluginStatus?.(reply.id, reply.state);
        else if (reply.kind === 'video-ready' && reply.cache) ready?.(reply.cache);
        else if (reply.kind === 'error' && typeof reply.message === 'string') failed(new Error(reply.message));
        else if (reply.kind === 'result' && 'value' in reply) {
          cleanup();
          if (signal?.aborted) { this.close(); reject(new Error('Processing cancelled')); }
          else resolve(reply.value as T);
        } else failed(new Error('Invalid native service response'));
      };
      const cancel = () => {
        child.stdin.write('{"op":"cancel"}\n');
        timer = setTimeout(() => child.kill(), 10_000);
      };
      lines.on('line', receive);
      child.once('close', closed);
      child.once('error', failed);
      child.stdin.once('error', failed);
      child.stderr.on('data', log);
      signal?.addEventListener('abort', cancel, { once: true });
      child.stdin.write(JSON.stringify(request) + '\n', error => { if (error) failed(error); });
      if (signal?.aborted) cancel();
    });
  }
}
