import { useRef, useState } from 'react';
import type { ModelProgress, ModelTransfer } from '../../../../backend/javascript/models/shared/contract';

export function useModelTransfer() {
    const controller = useRef<AbortController | null>(null);
    const [progress, setProgress] = useState<ModelProgress | null>(null);
    const [cancelling, setCancelling] = useState(false);

    const cancel = () => {
        controller.current?.abort();
        setCancelling(true);
    };

    const run = async <T>(action: (options: ModelTransfer) => Promise<T>): Promise<T> => {
        if (controller.current) throw new Error('Model transfer is already in progress');
        const transfer = new AbortController();
        controller.current = transfer;
        setProgress({ phase: 'preparing', received: 0 });
        setCancelling(false);
        try {
            return await action({ signal: transfer.signal, onProgress: setProgress });
        } finally {
            controller.current = null;
            setProgress(null);
            setCancelling(false);
        }
    };

    return { progress, cancelling, cancel, run };
}
