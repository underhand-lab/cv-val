import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { bundledPluginIds, listBundledPlugins } from '@apps/browser-analysis/bundled-plugins';
import { useBundledItems } from '../hooks/useBundledItems';
import PoloManagementTabs from './PoloManagementTabs';
import PoloSettingsListRow from './PoloSettingsListRow';
import PoloIcon from './PoloIcon';
import type { DesktopPlugins, InstalledPlugin, PluginResultsUpdate } from '../../../../../backend/javascript/models/shared/contract';

interface Props {
  isOpen: boolean;
  api?: DesktopPlugins;
  sessionId?: string;
  onResults(update: PluginResultsUpdate): void;
  onRemove(id: string): void;
}

export default function WasmPluginsPanel({ isOpen, api, sessionId, onResults, onRemove }: Props) {
  const { t } = useTranslation();
  const [items, setItems] = useState<InstalledPlugin[]>([]);
  const [bundled, setBundled] = useState<InstalledPlugin[]>([]);
  const bundles = useBundledItems('plugins');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    if (!api) return;
    setItems(await api.list());
  }, [api]);

  useEffect(() => {
    if (!isOpen) return;
    void listBundledPlugins().then(setBundled);
    void refresh().catch(value => setError(String(value)));
  }, [isOpen, refresh]);

  if (!isOpen) return null;
  const run = async (action: (sessionId?: string) => Promise<PluginResultsUpdate | { plugin: InstalledPlugin } & PluginResultsUpdate | null>, removedId?: string) => {
    setBusy(true);
    setError('');
    try {
      const result = await action(sessionId);
      if (result && 'analysisTools' in result && typeof result.analysisVersion === 'number' && result.sessionId === sessionId) onResults(result);
      if (removedId) onRemove(removedId);
      await refresh();
      if (result?.pluginErrors?.length) setError(result.pluginErrors.map(item => `${item.id}: ${item.error}`).join('\n'));
    } catch (value) { setError(value instanceof Error ? value.message : String(value)); }
    finally { setBusy(false); }
  };

  const combined = new Map(bundled.map(plugin => [plugin.id, plugin]));
  items.forEach(plugin => combined.set(plugin.id, plugin));
  const active = [...combined.values()].filter(plugin => !bundles.disabled.includes(plugin.id));
  const remove = (id: string) => {
    if (bundledPluginIds.includes(id)) {
      bundles.setEnabled(id, false);
      onRemove(id);
    } else if (api) {
      void run(session => api.remove(id, session), id);
    }
  };

  return (
    <PoloManagementTabs title={t('plugins.management')}
      actions={<button type="button" className="polo-glass-action" disabled={!api || busy}
        onClick={() => { if (api) void run(id => api.importPackage(id)); }}>{t('plugins.register')}</button>}
      status={error ? <pre role="alert" style={{ whiteSpace: 'pre-wrap' }}>{error}</pre> : undefined}
      installed={
      <div className="polo-settings-list-items">
        {!api && <p>{t('plugins.desktopOnly')}</p>}
        {!busy && active.length === 0 && <p>{t('plugins.empty')}</p>}
        {active.map(plugin => <PoloSettingsListRow key={plugin.id} icon={<PoloIcon name="plugins" />}
          action={<button type="button" className="polo-glass-action" disabled={busy} onClick={() => remove(plugin.id)}>{t('plugins.remove')}</button>}>
          {plugin.label}{plugin.version && ` · ${plugin.version}`}
        </PoloSettingsListRow>)}
      </div>}
      catalog={<div className="polo-settings-list-items">
        {bundled.map(plugin => <PoloSettingsListRow key={plugin.id} icon={<PoloIcon name="plugins" />}
          action={<button type="button" className="polo-glass-action" disabled={!bundles.disabled.includes(plugin.id)} onClick={() => bundles.setEnabled(plugin.id, true)}>
            {t(bundles.disabled.includes(plugin.id) ? 'common.add' : 'models.isInstalled')}
          </button>}>{plugin.label}</PoloSettingsListRow>)}
      </div>} />
  );
}
