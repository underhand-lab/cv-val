import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Div } from '@shared/bridges/UIBridge.ts';
import type { DesktopPlugins, InstalledPlugin, PluginResultsUpdate } from '@shared/models/contract';

interface Props {
  isOpen: boolean;
  close(): void;
  api?: DesktopPlugins;
  sessionId?: string;
  onResults(update: PluginResultsUpdate): void;
  onRemove(id: string): void;
}

export default function WasmPluginsModal({ isOpen, close, api, sessionId, onResults, onRemove }: Props) {
  const { t } = useTranslation();
  const [items, setItems] = useState<InstalledPlugin[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    if (!api) return;
    setItems(await api.list());
  }, [api]);

  useEffect(() => {
    if (isOpen) void refresh().catch(value => setError(String(value)));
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

  return <Div role="dialog" aria-modal="true" aria-label={t('plugins.title')} style={{ position: 'fixed', inset: 0, zIndex: 5000, background: '#0008', display: 'grid', placeItems: 'center' }}>
    <Div style={{ background: 'var(--surface, white)', color: 'var(--text, black)', padding: 24, width: 'min(560px, 92vw)', maxHeight: '80vh', overflow: 'auto', borderRadius: 12 }}>
      <h2>{t('plugins.title')}</h2>
      {!api && <p>{t('plugins.desktopOnly')}</p>}
      <Div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
        <Button disabled={!api || busy} onClick={() => void run(id => api!.importPackage(id))}>{t('plugins.install')}</Button>
        <Button onClick={close}>{t('plugins.close')}</Button>
      </Div>
      {items.map(plugin => <Div key={plugin.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, borderTop: '1px solid #8885', padding: '10px 0' }}>
        <span>{plugin.label} · {plugin.id} · {plugin.version}</span>
        <Button disabled={busy} onClick={() => void run(id => api!.remove(plugin.id, id), plugin.id)}>{t('plugins.remove')}</Button>
      </Div>)}
      {error && <pre role="alert" style={{ whiteSpace: 'pre-wrap' }}>{error}</pre>}
    </Div>
  </Div>;
}
