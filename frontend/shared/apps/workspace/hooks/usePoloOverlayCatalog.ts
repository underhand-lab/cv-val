import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PipelineResult } from '@backend/pipeline/result';
import { VIDEO_OVERLAYS } from '@modules/OverlayRegistry';
import type { OverlayCatalog } from '@modules/types/overlay-catalog';
import { OVERLAY_DEFINITION_LIMIT, parseOverlayDefinition, type OverlayDefinition } from '@modules/video/external/definition';
import { ExternalOverlay } from '@modules/video/external/ExternalOverlay';
import type { PoloIconName } from '../components/PoloIcon';
import { readExternalOverlays, writeExternalOverlays } from './external-overlays';
import { useBundledItems } from './useBundledItems';

const icons: Record<string, PoloIconName> = {
    'pose-video': 'models',
    'grf-video': 'analysis',
    'track-ball-video': 'ball',
    'track-bat-video': 'bat',
};

export function usePoloOverlayCatalog(targets: PipelineResult['targets'] | undefined) {
    const { t, i18n } = useTranslation();
    const { disabled, setEnabled } = useBundledItems('overlays');
    const [definitions, setDefinitions] = useState(readExternalOverlays);
    const external = useMemo(() => definitions.map(definition => new ExternalOverlay(definition)), [definitions]);
    const catalog = useMemo<OverlayCatalog>(() => ({
        disabled, external,
        targetSchemas: Object.fromEntries(Object.entries(targets ?? {}).map(([id, schema]) => [id, schema.id])),
    }), [disabled, external, targets]);

    const language = i18n.resolvedLanguage ?? i18n.language;
    const bundled = VIDEO_OVERLAYS.map(({ type, title, locales }) => ({
        // 영상 모듈의 번역이 아직 등록되지 않았을 수 있어 오버레이의 번역을 기본값으로 씁니다.
        id: type, name: t(`analysisTools.${type}`, locales?.[language]?.analysisTools?.[type] ?? title) as string,
        icon: icons[type] ?? 'overlays' as const, available: !disabled.includes(type),
    }));
    const installed = [...bundled.filter(overlay => overlay.available), ...external.map(({ type, definition }) => ({
        id: type, name: `${definition.label} · ${definition.version}`, icon: 'overlays' as const, available: true,
    }))];

    const save = (next: OverlayDefinition[]) => {
        writeExternalOverlays(next);
        setDefinitions(next);
    };
    const install = async (file: File) => {
        if (file.size > OVERLAY_DEFINITION_LIMIT) throw new Error('Overlay definition exceeds 64 KiB');
        const definition = parseOverlayDefinition(await file.text());
        const current = readExternalOverlays();
        const previous = current.find(({ id }) => id === definition.id);
        if (previous && !window.confirm(t('overlays.confirmReplace', {
            label: previous.label, previous: previous.version, next: definition.version, interpolation: { escapeValue: false },
        }))) return;
        save(previous ? current.map(item => item === previous ? definition : item) : [...current, definition]);
    };
    const remove = (id: string) => {
        const overlay = external.find(({ type }) => type === id);
        if (overlay) save(readExternalOverlays().filter(item => item.id !== overlay.definition.id));
        else setEnabled(id, false);
    };

    return { catalog, bundled, installed, install, remove, restore: (id: string) => setEnabled(id, true) };
}
