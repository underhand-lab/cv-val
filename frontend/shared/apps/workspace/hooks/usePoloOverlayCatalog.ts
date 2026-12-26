import { useTranslation } from 'react-i18next';
import { VIDEO_OVERLAYS } from '@modules/OverlayRegistry';
import type { PoloIconName } from '../components/PoloIcon';
import { useBundledItems } from './useBundledItems';

const icons: Record<string, PoloIconName> = {
    'pose-video': 'models',
    'grf-video': 'analysis',
    'track-ball-video': 'ball',
    'track-bat-video': 'bat',
};

export function usePoloOverlayCatalog() {
    const { t, i18n } = useTranslation();
    const { disabled, setEnabled } = useBundledItems('overlays');
    const language = i18n.resolvedLanguage ?? i18n.language;
    const overlays = VIDEO_OVERLAYS.map(({ type, title, locales }) => ({
        // 영상 모듈의 번역이 아직 등록되지 않았을 수 있어 오버레이의 번역을 기본값으로 씁니다.
        id: type, name: t(`analysisTools.${type}`, locales?.[language]?.analysisTools?.[type] ?? title) as string,
        icon: icons[type] ?? 'overlays' as const, available: !disabled.includes(type),
    }));
    return { overlays, disabled, setEnabled };
}
