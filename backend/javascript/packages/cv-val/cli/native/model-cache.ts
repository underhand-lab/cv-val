import type { WasmFrame } from '../../../../models/shared/wasm/instance';

interface ModelSession {
  process(frame: WasmFrame): Promise<unknown>;
  dispose(): Promise<void>;
  reset?(): Promise<void>;
}

export class ModelCache {
  private entry?: { key: string; session: ModelSession };

  async acquire(key: string, create: () => Promise<ModelSession>): Promise<ModelSession> {
    if (this.entry?.key !== key) {
      await this.clear();
      this.entry = { key, session: await create() };
    } else {
      await this.entry.session.reset?.();
    }
    const { session } = this.entry;
    return {
      async process(frame) {
        return session.process(frame);
      },
      async dispose() {},
    };
  }

  async clear() {
    const previous = this.entry;
    this.entry = undefined;
    await previous?.session.dispose();
  }
}
