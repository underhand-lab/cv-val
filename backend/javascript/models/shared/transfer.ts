import type { ModelProgress, ModelTransfer } from './contract';

export const CANCELLED = 'Model transfer cancelled';

export function checkTransfer(transfer?: ModelTransfer): void {
    if (transfer?.signal?.aborted) throw new Error(CANCELLED);
}

export function transferError(error: unknown, transfer?: ModelTransfer): never {
    checkTransfer(transfer);
    throw error;
}

export function reportBytes(transfer: ModelTransfer | undefined, phase: ModelProgress['phase'], total: number) {
    let received = 0;
    let last = 0;
    transfer?.onProgress?.({ phase, received, total });
    return (count: number) => {
        received += count;
        if (received === total || received - last >= 1024 * 1024) {
            last = received;
            transfer?.onProgress?.({ phase, received, total });
        }
    };
}
