import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { InputFile } from '@shared/bridges/UIBridge.ts';
import type { usePoloOverlayCatalog } from '../hooks/usePoloOverlayCatalog';
import PoloModuleSettings from './PoloModuleSettings';

export default function PoloOverlaySettings({ overlays }: { overlays: ReturnType<typeof usePoloOverlayCatalog> }) {
    const { t } = useTranslation();
    const input = useRef<HTMLInputElement>(null);
    const [error, setError] = useState('');
    const attempt = async (action: () => void | Promise<void>) => {
        setError('');
        try {
            await action();
        } catch (value) {
            setError(value instanceof Error ? value.message : String(value));
        }
    };

    return <>
        <InputFile ref={input} style={{ display: 'none' }} accept=".json" onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void attempt(() => overlays.install(file));
        }} />
        <PoloModuleSettings title={t('overlays.management')} emptyMessage={t('overlays.empty')} importLabel={t('overlays.register')}
            status={error && <p role="alert">{t('overlays.failed')} {error}</p>}
            modules={overlays.installed} catalog={overlays.bundled}
            onImport={() => input.current?.click()} onRestore={overlays.restore}
            onRemove={id => void attempt(() => overlays.remove(id))} />
    </>;
}
