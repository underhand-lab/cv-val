import { createInstance, type WasmFrame } from './instance';
import type { VerifiedWasmPackage } from './package';

export type Request =
  | { op: 'init'; model: VerifiedWasmPackage }
  | { op: 'process'; frame: WasmFrame }
  | { op: 'dispose' };

export type Response = { ok: true; value?: unknown } | { ok: false; error: string };

export function workerHandler(reply: (message: Response) => void) {
  let session: Awaited<ReturnType<typeof createInstance>> | undefined;
  return async (request: Request) => {
    try {
      if (request.op === 'init') {
        session = await createInstance(request.model);
        reply({ ok: true });
      } else if (request.op === 'process') {
        if (!session) throw new Error('Wasm worker is not initialized');
        reply({ ok: true, value: session.process(request.frame) });
      } else {
        session?.dispose();
        session = undefined;
        reply({ ok: true });
      }
    } catch (error) {
      if (request.op !== 'dispose') {
        try { session?.dispose(); } catch { /* Preserve the operation error. */ }
      }
      session = undefined;
      reply({ ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  };
}
