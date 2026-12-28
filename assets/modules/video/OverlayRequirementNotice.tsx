import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Div } from '@shared/bridges/UIBridge.ts';
import type { CVValData } from '@backend/cv-val/core/data/cvval-data';
import { usePluginRunner } from '@modules/types/plugin-runner';
import { useOverlayCatalog } from '@modules/types/overlay-catalog';
import { incompatibleResults, missingRequirements, type OverlayRequirements } from './overlay-requirements';

interface Props {
    data: CVValData | null;
    requires?: OverlayRequirements;
}

export const overlayRequirementLocales = {
    en: {
        overlayRequirements: {
            targets: "Analysis required: {{targets}}",
            plugins: "Plugin result required: {{plugins}}",
            incompatible: "Unsupported result format: {{results}}",
            run: "Run plugin",
            running: "Running…",
            noSource: "This file has no source analysis result. Analyze the video again.",
            target: { pose: "Pose", ball: "Ball", bat: "Bat" }
        }
    },
    ko: {
        overlayRequirements: {
            targets: "필요한 분석: {{targets}}",
            plugins: "필요한 플러그인 결과: {{plugins}}",
            incompatible: "지원하지 않는 결과 형식: {{results}}",
            run: "플러그인 실행",
            running: "실행 중…",
            noSource: "원본 분석 결과가 없습니다. 영상을 다시 분석해 주세요.",
            target: { pose: "자세", ball: "공", bat: "배트" }
        }
    }
};

/** 오버레이가 선언한 결과가 없을 때 안내하고, 누락된 플러그인만 실행합니다. */
export function OverlayRequirementNotice({ data, requires }: Props) {
    const { t } = useTranslation();
    const runner = usePluginRunner();
    const { targetSchemas } = useOverlayCatalog();
    const [error, setError] = useState('');
    if (!data || !requires) return null;

    const missing = missingRequirements(data, requires);
    if (missing.targets.length) {
        const targets = missing.targets.map(id => t(`overlayRequirements.target.${id}`, id)).join(', ');
        return <Div role="status">{t('overlayRequirements.targets', { targets })}</Div>;
    }
    const incompatible = incompatibleResults(data, requires, targetSchemas);
    if (incompatible.length) {
        return <Div role="status">{t('overlayRequirements.incompatible', { results: incompatible.join(', ') })}</Div>;
    }
    if (!missing.plugins.length) return null;

    const run = async () => {
        setError('');
        try {
            await runner?.run(missing.plugins);
        } catch (value) {
            setError(value instanceof Error ? value.message : String(value));
        }
    };

    return (
        <Div role="status" style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            <span>{t('overlayRequirements.plugins', { plugins: missing.plugins.join(', ') })}</span>
            {runner?.available && (
                <Button onClick={run} disabled={runner.busy} style={{ margin: 0 }}>
                    {t(runner.busy ? 'overlayRequirements.running' : 'overlayRequirements.run')}
                </Button>
            )}
            {runner && !runner.available && <span>{t('overlayRequirements.noSource')}</span>}
            {error && <span role="alert">{error}</span>}
        </Div>
    );
}
