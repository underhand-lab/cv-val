import { useTranslation } from 'react-i18next';
import type { ModelProgress } from '../../../../backend/javascript/models/shared/contract';

export function modelSize(bytes: number): string {
    return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
}

export function ModelTransferStatus({ progress, cancelling }: { progress: ModelProgress; cancelling: boolean }) {
    const { t } = useTranslation();
    const label = cancelling ? t('models.cancelling', 'Cancelling…') : t(`models.phase.${progress.phase}`);
    return (
        <div>
            <div role="status">
                {label}
                {progress.total ? ` ${modelSize(progress.received)} / ${modelSize(progress.total)}` : ''}
            </div>
            {progress.phase !== 'committing' && <progress aria-label={label} value={progress.total ? progress.received : undefined} max={progress.total} />}
        </div>
    );
}
