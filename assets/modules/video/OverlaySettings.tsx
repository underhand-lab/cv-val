import React from 'react';
import { useTranslation } from 'react-i18next';
import { InputCheckbox, Toggle } from '@shared/bridges/UIBridge.ts';
import type { AnalysisSettingsProps } from '@modules/types/analysis-module';
import type { VideoModulePlugin } from '@modules/VideoModule';
import { OverlayRequirementNotice } from './OverlayRequirementNotice';
import { isOverlayVisible, overlaySettings } from './overlay-visibility';

interface Props extends AnalysisSettingsProps<Record<string, any>> {
    overlay: VideoModulePlugin<any, any>;
}

/** 오버레이별 컴포넌트로 분리해, 오버레이를 제거해도 다른 오버레이의 훅 순서가 바뀌지 않게 합니다. */
export function OverlaySettings({ overlay, data, settings, onSettingsChange }: Props) {
    const { t } = useTranslation();
    const own = overlaySettings(settings, overlay);
    const visible = isOverlayVisible(settings, overlay);
    const update = (next: any) => onSettingsChange({ ...settings, [overlay.type]: next });

    return (
        <Toggle title={t(`analysisTools.${overlay.type}`, overlay.title) as string}>
            <InputCheckbox
                label={t('settings.showOverlay', '영상에 표시')}
                checked={visible}
                onChange={(e) => update({ ...own, [overlay.visibilityKey]: e.target.checked })}
            />
            {visible && <OverlayRequirementNotice data={data} requires={overlay.requires} />}
            {overlay.getSettingComponent({ data, settings: own, onSettingsChange: update })}
        </Toggle>
    );
}
