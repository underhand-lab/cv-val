import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Div } from '@shared/bridges/UIBridge';
import { ModelTransferStatus, modelSize } from '@shared/models/ModelTransferStatus';
import { CANCELLED } from '../../../../backend/javascript/models/shared/transfer';
import PoloManagementTabs from '@apps/workspace/components/PoloManagementTabs';
import PoloSettingsListRow from '@apps/workspace/components/PoloSettingsListRow';
import { listBundledPipelines } from './bundled-pipelines';
import ModelPackageIcon, { type ModelIconSource } from './ModelPackageIcon';
import PoloIcon from '@apps/workspace/components/PoloIcon';
import { getBundledPipeline } from './bundled-pipelines';
import { useModelTransfer } from './useModelTransfer';
import type { ModelListing, ModelStorage, InstalledModel, ModelTransfer } from '../../../../backend/javascript/models/shared/contract';

interface Props {
    isOpen: boolean;
    storage: ModelStorage;
    installed: readonly InstalledModel[];
    refresh(): Promise<void>;
    bundles: { disabled: readonly string[]; setEnabled(id: string, enabled: boolean): void };
}

export default function ModelStoragePanel({ isOpen, storage, installed, refresh, bundles }: Props) {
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

    const activeBundles = listBundledPipelines().filter(model =>
        model.bundled && model.available && !bundles.disabled.includes(model.id) && !installedById.has(model.id));
    const packageIcon = (model: ModelIconSource) => isOpen &&
        <ModelPackageIcon model={model} fallback={<PoloIcon name="models" />} />;

    return (
        <Div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {transfer.progress && <ModelTransferStatus progress={transfer.progress} cancelling={transfer.cancelling} />}
                {transfer.progress && transfer.progress.phase !== 'committing' && (
                    <Button disabled={transfer.cancelling} onClick={transfer.cancel}>{t('shared.cancel', 'Cancel')}</Button>
                )}
                {busy && !transfer.progress && <p role="status">{t('models.working', 'Updating packages…')}</p>}
                {notice && <p role="status">{notice}</p>}
                {error && <p role="alert">{error}</p>}
            <PoloManagementTabs title={t('models.packageManagement')} actions={<>
                    {storage.nativePicker && <button type="button" className="polo-glass-action" disabled={busy}
                        onClick={() => void install(options => storage.importPackage('folder', undefined, options))}>
                        {t('models.importFolder', 'Import folder')}
                    </button>}
                    {!storage.nativePicker && <input
                        ref={zipInput} type="file" accept=".zip,application/zip" hidden
                        onChange={event => {
                            const file = event.target.files?.[0];
                            event.target.value = '';
                            if (file) void install(options => storage.importPackage('zip', file, options));
                        }}
                    />}
                    <button type="button" className="polo-glass-action" disabled={busy} onClick={() => {
                        if (storage.nativePicker) void install(options => storage.importPackage('zip', undefined, options));
                        else zipInput.current?.click();
                    }}>
                        {t('models.importZip', 'Import ZIP')}
                    </button>
            </>} installed={<div className="polo-settings-list-items">
                {installed.length === 0 && activeBundles.length === 0 && <p>{t('models.empty', 'No installed packages')}</p>}
                {installed.map(model => (
                    <PoloSettingsListRow key={model.id}
                        icon={packageIcon({ ...model, icon: model.pipeline?.icon, installed: true })}
                        action={<button type="button" className="polo-glass-action" disabled={busy} onClick={() => void mutate(() => storage.remove(model.id))}>
                            {t('models.remove', 'Remove')}
                        </button>}>
                        <span>
                            {model.label} · {model.version} · {modelSize(model.size)}
                            · v3
                            {model.pipeline && <>
                                <br />
                                {Object.values(model.targets).map(target => target.label).join(', ')}
                                {' · '}{t('models.pipelineExecutionAvailable', 'Ready to analyze')}
                            </>}
                        </span>
                    </PoloSettingsListRow>
                ))}
                {activeBundles.map(model => <PoloSettingsListRow key={model.id}
                    icon={packageIcon({ ...model, icon: getBundledPipeline(model.id, model.version)?.manifest.icon })}
                    action={<button type="button" className="polo-glass-action" disabled={busy}
                        onClick={() => bundles.setEnabled(model.id, false)}>{t('models.remove')}</button>}>
                    {model.label} · {model.version}
                </PoloSettingsListRow>)}
            </div>} catalog={<div className="polo-settings-list-items">
            {catalogError && <p role="alert">{catalogError}</p>}
            {catalog.map(model => {
                const installed = installedById.get(model.id);
                const icon = model.bundled ? getBundledPipeline(model.id, model.version)?.manifest.icon : undefined;
                const restore = model.bundled && bundles.disabled.includes(model.id) && !installed;
                const identical = installed?.version === model.version;
                const label = model.available === false ? t('models.unavailable')
                    : identical ? t('models.isInstalled')
                    : restore ? t('common.add')
                    : model.bundled ? t('models.isInstalled')
                    : installed ? t('models.replace') : t('models.download');
                return (
                    <PoloSettingsListRow key={`${model.id}@${model.version}`}
                        icon={packageIcon({ ...model, icon })}
                        action={<button type="button" className="polo-glass-action"
                            disabled={busy || model.available === false || identical || (model.bundled && !restore)}
                            onClick={() => {
                                if (restore) bundles.setEnabled(model.id, true);
                                else void install(options => storage.download(model.id, model.version, options));
                            }}>
                            {label}
                        </button>}>
                        {model.label} · {model.version}{model.size > 0 ? ` · ${modelSize(model.size)}` : ''}
                    </PoloSettingsListRow>
                );
            })}
            </div>} />
        </Div>
    );
}
