import { modelChannels } from './channels';
import type { WebContents } from 'electron';
import type { ModelTransfer } from '../../../../backend/javascript/models/shared/contract';
import { checkTransfer, transferError } from '../../../../backend/javascript/models/shared/transfer';

export class DesktopTransfers {
    private readonly running = new Map<string, AbortController>();

    cancel(owner: WebContents, requestId: string): void {
        this.running.get(`${owner.id}:${requestId}`)?.abort();
    }

    async run<T>(
        owner: WebContents, requestId: string | undefined, action: (transfer?: ModelTransfer) => Promise<T>,
    ): Promise<T> {
        if (requestId === undefined) return action();
        if (typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/.test(requestId)) throw new Error('Invalid transfer request');
        const key = `${owner.id}:${requestId}`;
        if (this.running.has(key)) throw new Error('Transfer is already running');

        const controller = new AbortController();
        const abort = () => controller.abort();
        const transfer: ModelTransfer = {
            signal: controller.signal,
            onProgress(progress) {
                if (!owner.isDestroyed()) owner.send(modelChannels.modelsProgress, requestId, progress);
            },
        };
        this.running.set(key, controller);
        owner.once('destroyed', abort);
        try {
            checkTransfer(transfer);
            transfer.onProgress?.({ phase: 'preparing', received: 0 });
            return await action(transfer);
        } catch (error) {
            return transferError(error, transfer);
        } finally {
            owner.removeListener('destroyed', abort);
            this.running.delete(key);
        }
    }
}
