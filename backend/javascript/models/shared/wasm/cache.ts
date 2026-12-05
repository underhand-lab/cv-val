import type { WasmManifest, VerifiedWasmPackage } from './package';
import { runWasmModel, type WasmWorker } from './runner';

type Session = Awaited<ReturnType<typeof runWasmModel>>;
const idleBudget = 256 * 1024 * 1024;

function identity(manifest: WasmManifest) {
  const { id, version, resultType, backend, model, config, files, engine } = manifest;
  const declarations = files.map(file => [file.path, file.size, file.sha256]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const engineContract = engine && [
    engine.abiVersion, engine.cpu, engine.gpu?.path, engine.gpu?.capability, [...engine.functions].sort(),
  ];
  return JSON.stringify([id, version, resultType, backend.abiVersion, backend.reuse, backend.path, model, config, declarations, engineContract]);
}

export class WasmSessionCache {
  private idle?: { key: string; session: Session };
  private generation = 0;

  async clear() {
    this.generation++;
    const previous = this.idle;
    this.idle = undefined;
    await previous?.session.dispose();
  }

  async acquire(
    manifest: WasmManifest,
    load: () => Promise<VerifiedWasmPackage>,
    worker: () => WasmWorker,
    signal?: AbortSignal,
  ): Promise<Pick<Session, 'process' | 'dispose'>> {
    signal?.throwIfAborted();
    const assetBytes = manifest.files.reduce((bytes, file) => bytes + file.size, 0);
    if (!manifest.backend.reuse || assetBytes >= idleBudget) {
      return runWasmModel(await load(), worker, { signal });
    }

    const key = identity(manifest);
    const generation = this.generation;
    const previous = this.idle;
    this.idle = undefined;
    let session: Session | undefined;
    const cancellation = new AbortController();
    const abort = () => {
      cancellation.abort(signal!.reason);
      session?.abort(signal!.reason);
    };
    signal?.addEventListener('abort', abort, { once: true });
    try {
      if (previous && previous.key === key && !previous.session.closed) {
        session = previous.session;
        await session.begin();
      } else {
        await previous?.session.dispose();
        session = await runWasmModel(await load(), worker, { signal: cancellation.signal });
      }
      signal?.throwIfAborted();
    } catch (error) {
      signal?.removeEventListener('abort', abort);
      await session?.dispose();
      throw error;
    }
    const active = session;
    let released = false;
    return {
      process(frame) {
        if (released) return Promise.reject(new Error('Wasm analysis has closed'));
        return active.process(frame);
      },
      dispose: async () => {
        if (released) return;
        released = true;
        try {
          if (!active.closed && !signal?.aborted && generation === this.generation &&
              await active.memoryBytes() + assetBytes <= idleBudget &&
              !signal?.aborted && generation === this.generation && !this.idle) {
            this.idle = { key, session: active };
          } else {
            await active.dispose();
          }
        } catch {
          await active.dispose();
        } finally {
          signal?.removeEventListener('abort', abort);
        }
      },
    };
  }
}
