import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Modal from '@shared/components/Modal';
import { Button, Div } from '@shared/bridges/UIBridge';
import { ModelTransferStatus, modelSize } from '@shared/models/ModelTransferStatus';
import { CANCELLED } from '@shared/models/transfer';
import { useModelTransfer } from './useModelTransfer';
import type { ModelListing, ModelStorage, InstalledModel, ModelTransfer } from '@shared/models/contract';

interface Props {
    isOpen: boolean;
    close(): void;
    storage: ModelStorage;
    installed: readonly InstalledModel[];
    refresh(): Promise<void>;
}

export default function ModelStorageModal({ isOpen, close, storage, installed, refresh }: Props) {
    const { t } = useTranslation();
    const [catalog, setCatalog] = useState<ModelListing[]>([]);
    const zipInput = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const transfer = useModelTransfer();
    const [error, setError] = useState<string | null>(null);
    const [catalogError, setCatalogError] = useState<string | null>(null);

    useEffect(() => {
        if (!isOpen) return;
        let active = true;
        setCatalog([]);
        setNotice(null);
        setError(null);
        setCatalogError(null);
        storage.catalog().then(
            models => { if (active) setCatalog(models); },
            reason => { if (active) setCatalogError(String(reason)); },
        );
        return () => { active = false; };
    }, [isOpen, storage]);

    const mutate = async (action: () => Promise<unknown>) => {
        setError(null);
        setNotice(null);
        setBusy(true);
        try {
            await action();
            await refresh();
        } catch (reason) {
            const message = reason instanceof Error ? reason.message : String(reason);
            if (message.endsWith(CANCELLED)) setNotice(t('models.cancelled', 'Transfer cancelled'));
            else if ((reason instanceof DOMException && reason.name === 'QuotaExceededError') || /ENOSPC/.test(message)) {
                setError(t('models.noSpace', 'There is not enough space to install the model.'));
            } else setError(message);
        } finally {
            setBusy(false);
        }
    };

    const install = (action: (options: ModelTransfer) => Promise<unknown>) => mutate(() => transfer.run(action));
    const installedById = new Map(installed.map(model => [model.id, model]));

    return (
        <Modal isOpen={isOpen} onClose={() => { if (!busy) close(); }} title={t('models.title', 'Model management')}>
            <Div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxHeight: '65vh', overflowY: 'auto' }}>
                <Div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {storage.nativePicker && <Button disabled={busy} onClick={() => void install(options => storage.importPackage('folder', undefined, options))}>
                        {t('models.importFolder', 'Import folder')}
                    </Button>}
                    {!storage.nativePicker && <input
                        ref={zipInput} type="file" accept=".zip,application/zip" hidden
                        onChange={event => {
                            const file = event.target.files?.[0];
                            event.target.value = '';
                            if (file) void install(options => storage.importPackage('zip', file, options));
                        }}
                    />}
                    <Button disabled={busy} onClick={() => {
                        if (storage.nativePicker) void install(options => storage.importPackage('zip', undefined, options));
                        else zipInput.current?.click();
                    }}>
                        {t('models.importZip', 'Import ZIP')}
                    </Button>
                </Div>
                {transfer.progress && <ModelTransferStatus progress={transfer.progress} cancelling={transfer.cancelling} />}
                {transfer.progress && transfer.progress.phase !== 'committing' && (
                    <Button disabled={transfer.cancelling} onClick={transfer.cancel}>{t('shared.cancel', 'Cancel')}</Button>
                )}
                {busy && !transfer.progress && <p role="status">{t('models.working', 'Updating models…')}</p>}
                {notice && <p role="status">{notice}</p>}
                {error && <p role="alert">{error}</p>}
                <h3>{t('models.installed', 'Installed packages')}</h3>
                {installed.length === 0 && <p>{t('models.empty', 'No installed packages')}</p>}
                {installed.map(model => (
                    <Div key={model.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span>
                            {model.label} · {model.version} · {modelSize(model.size)}
                            · v3
                            {model.pipeline && <>
                                <br />
                                {Object.values(model.targets).map(target => target.label).join(', ')}
                                {' · '}{t('models.pipelineExecutionAvailable', 'Ready to analyze')}
                            </>}
                        </span>
                        <Button disabled={busy} onClick={() => void mutate(() => storage.remove(model.id))}>
                            {t('models.remove', 'Remove')}
                        </Button>
                    </Div>
                ))}
                {catalogError && <p role="alert">{catalogError}</p>}
                {catalog.length > 0 && <h3>{t('models.catalog', 'Catalog')}</h3>}
                {catalog.map(model => {
                    const installed = installedById.get(model.id);
                    const identical = installed?.version === model.version;
                    const label = model.available === false ? t('models.unavailable')
                        : identical ? t('models.isInstalled')
                        : model.bundled ? t('models.bundled')
                        : installed ? t('models.replace') : t('models.download');
                    return (
                        <Div key={`${model.id}@${model.version}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                            <span>{model.label} · {model.version}{model.size > 0 ? ` · ${modelSize(model.size)}` : ''}</span>
                            <Button disabled={busy || model.available === false || identical || model.bundled}
                                onClick={() => void install(options => storage.download(model.id, model.version, options))}>
                                {label}
                            </Button>
                        </Div>
                    );
                })}
            </Div>
        </Modal>
    );
}
