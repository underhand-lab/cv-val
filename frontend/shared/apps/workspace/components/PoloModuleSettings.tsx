import { useTranslation } from 'react-i18next';
import PoloManagementTabs from './PoloManagementTabs';
import PoloSettingsListRow from './PoloSettingsListRow';
import PoloIcon, { type PoloIconName } from './PoloIcon';

interface Entry { id: string; name: string; icon: PoloIconName; available: boolean }
interface Props {
    modules: readonly Entry[];
    catalog: readonly Entry[];
    onRemove(id: string): void;
    onRestore(id: string): void;
    onImport?(): void;
    title?: string;
    emptyMessage?: string;
}

export default function PoloModuleSettings({ modules, catalog, onRemove, onRestore, onImport, title, emptyMessage }: Props) {
    const { t } = useTranslation();
    const removeLabel = t('settings.removeModule');
    return <PoloManagementTabs title={title ?? t('settings.moduleManagement')}
        actions={onImport && <button type="button" className="polo-glass-action" onClick={onImport}>{t('settings.registerModule')}</button>}
        installed={<div className="polo-settings-list-items">
            {modules.length === 0 && <p>{emptyMessage ?? t('settings.noInstalledModules')}</p>}
            {modules.map(({ id, name, icon, available }) => <PoloSettingsListRow key={id} icon={<PoloIcon name={icon} />}
                action={<button type="button" className="polo-glass-action" aria-label={`${removeLabel}: ${name}`}
                    onClick={() => onRemove(id)}>{removeLabel}</button>}>
                {name}
                {!available && <small>{t('settings.reloadModule')}</small>}
            </PoloSettingsListRow>)}
        </div>}
        catalog={<div className="polo-settings-list-items">{catalog.map(({ id, name, icon, available }) => <PoloSettingsListRow key={id} icon={<PoloIcon name={icon} />}
            action={<button type="button" className="polo-glass-action" disabled={available} onClick={() => onRestore(id)}>
                {t(available ? 'models.isInstalled' : 'common.add')}
            </button>}>{name}</PoloSettingsListRow>)}</div>} />;
}
