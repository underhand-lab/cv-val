import React from 'react';
import { useTranslation } from 'react-i18next';
import { Div, InputCheckbox, InputColor, InputNumber } from '@shared/bridges/UIBridge.ts';
import type { CVValData } from '@backend/cv-val/core/data/cvval-data';
import type { AnalysisSettingsProps } from '@modules/types/analysis-module';
import { VideoModulePlugin } from '@modules/VideoModule';
import type { OverlayRequirements } from '../overlay-requirements';
import type { OverlayDefinition } from './definition';
import { drawOverlayDefinition, type ExternalOverlaySettings, type ShapeSettings } from './render';

/** `InputColor`가 알파 값을 읽을 수 있는 형식으로 바꿉니다. */
function rgba(hex = '#ffffff') {
    const [r, g, b, a = 255] = hex.slice(1).match(/../g)!.map(part => parseInt(part, 16));
    return `rgba(${r}, ${g}, ${b}, ${Number((a / 255).toFixed(3))})`;
}

/** 설치한 JSON 정의를 영상 모듈의 오버레이로 연결합니다. */
export class ExternalOverlay extends VideoModulePlugin<ExternalOverlaySettings, null> {
    type: string;
    title: string;
    defaultSettings: ExternalOverlaySettings = { visible: true };
    requires: OverlayRequirements;

    constructor(readonly definition: OverlayDefinition) {
        super();
        const { targets = {}, plugins = {} } = definition.requires;
        // 정의 ID에는 연속된 하이픈을 쓸 수 없어 내장 오버레이와 번역 키가 겹치지 않습니다.
        this.type = `external--${definition.id}`;
        this.title = definition.label;
        this.requires = {
            targets: Object.keys(targets),
            plugins: Object.keys(plugins).map(id => ({ id })),
            schemas: { targets, plugins },
        };
    }

    /** 설치 목록이 바뀌어도 훅 순서가 유지되도록 훅을 사용하지 않습니다. */
    usePluginContext() { return null; }

    drawOverlay(ctx: CanvasRenderingContext2D, frameIdx: number, data: CVValData, settings: ExternalOverlaySettings) {
        if (data) drawOverlayDefinition(ctx, frameIdx, data, this.definition, settings);
    }

    getSettingComponent({ settings, onSettingsChange }: AnalysisSettingsProps<ExternalOverlaySettings>) {
        return <ShapeSettingsList definition={this.definition} settings={settings} onSettingsChange={onSettingsChange} />;
    }
}

function ShapeSettingsList({ definition, settings, onSettingsChange }: {
    definition: OverlayDefinition;
    settings: ExternalOverlaySettings;
    onSettingsChange(settings: ExternalOverlaySettings): void;
}) {
    const { t } = useTranslation();
    return definition.shapes.map(shape => {
        const own = settings.shapes?.[shape.id] ?? {};
        const update = (next: ShapeSettings) => onSettingsChange({
            ...settings, shapes: { ...settings.shapes, [shape.id]: { ...own, ...next } },
        });
        return (
            <Div key={shape.id} style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <InputCheckbox label={shape.label ?? shape.id} checked={own.visible !== false}
                    onChange={(e) => update({ visible: e.target.checked })} />
                <InputColor label={t('settings.shapeColor', '색상')} value={own.color ?? rgba(shape.color)}
                    onChange={color => update({ color })} />
                {shape.type === 'vector' && (
                    <Div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <label style={{ fontSize: '12px', fontWeight: 'bold', width: '80px' }}>{t('settings.arrowScale')}</label>
                        <InputNumber min="0" step="0.01" value={own.scale ?? shape.scale ?? 1}
                            onChange={(e) => {
                                const scale = parseFloat(e.target.value);
                                update({ scale: Number.isFinite(scale) ? scale : undefined });
                            }}
                            style={{ maxWidth: '70px', cursor: 'pointer' }} />
                    </Div>
                )}
            </Div>
        );
    });
}
