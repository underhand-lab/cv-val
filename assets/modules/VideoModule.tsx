import { useVideoFrame } from './video/hooks/useVideoFrame';
import { overlayRequirementLocales } from './video/OverlayRequirementNotice';
import { OverlaySettings } from './video/OverlaySettings';
import { isOverlayVisible, overlaySettings } from './video/overlay-visibility';
import { incompatibleResults, type OverlayRequirements } from './video/overlay-requirements';
import { useOverlayCatalog, type OverlayCatalog } from './types/overlay-catalog';
import React, { useRef, useState, useCallback, useEffect } from 'react';
import CanvasRenderer, { CanvasRendererHandle }
    from "@shared/components/ui-brick/react-web/custom/CanvasRenderer";
import { Div, Button } from '@shared/bridges/UIBridge.ts';
import { exportVideo } from '@shared/utils/exportVideo';
import { InputCheckbox } from '@shared/bridges/UIBridge.ts';
import { AnalysisViewProps, AnalysisSettingsProps, AnalysisModule }
    from '@modules/types/analysis-module.ts';
import { useTranslation } from 'react-i18next';

/**
 * VideoModule을 위한 플러그인 추상 클래스
 */
export abstract class VideoModulePlugin<TSettings, TContext = any> {
    abstract type: string;
    abstract title: string;
    abstract defaultSettings: TSettings;
    locales?: Record<string, any>;
    /** 오버레이를 그리는 데 필요한 분석 결과 */
    requires?: OverlayRequirements;
    /** 패널별 표시 여부를 저장하는 설정 키 */
    visibilityKey = 'visible';

    /**
     * 오버레이 그리기에 필요한 상태나 훅을 관리합니다.
     * React Component 내부에서 호출되므로 훅을 사용할 수 있습니다.
     */
    abstract usePluginContext(data: any | null, settings: TSettings): TContext;

    /**
     * 배경 이미지 위에 오버레이를 그립니다.
     */
    abstract drawOverlay(ctx: CanvasRenderingContext2D, frameIdx: number, data: any, settings: TSettings, context: TContext): void;
    
    /**
     * 설정 UI 컴포넌트를 반환합니다.
     */
    abstract getSettingComponent(props: AnalysisSettingsProps<TSettings>): React.ReactNode;

    /**
     * 시각화 모듈 초기화
     */
    init?(context: { data: any | null; settings: TSettings }): void;

    /**
     * 시각화 리소스 해제
     */
    cleanup?(): void;
}

/**
 * 공통 비디오 모듈 생성 함수
 */
export function createVideoModule(
    plugins: VideoModulePlugin<any, any>[],
    moduleId: string,
    moduleTitle: string
): AnalysisModule<Record<string, any>> {

    const defaultModuleSettings = {
        showBackground: true,
    };
    
    const drawOverlays = (ctx: CanvasRenderingContext2D, frameIdx: number, data: any, settings: Record<string, any>,
        contexts: any[], { disabled, external, targetSchemas }: OverlayCatalog) => {
        [...plugins, ...external].forEach((p, i) => {
            if (disabled.includes(p.type) || !isOverlayVisible(settings, p)) return;
            if (data && p.requires && incompatibleResults(data, p.requires, targetSchemas).length) return;
            p.drawOverlay(ctx, frameIdx, data, overlaySettings(settings, p), contexts[i]);
        });
    };

    const VideoView: React.FC<AnalysisViewProps<Record<string, any>>> = ({ data, currentFrame, settings }) => {
        const rendererRef = useRef<CanvasRendererHandle>(null);
        const backgroundImage = useVideoFrame(data, currentFrame);
        const catalog = useOverlayCatalog();
        
        // 각 플러그인의 훅을 순서대로 호출하여 컨텍스트 획득
        const contexts = plugins.map(p => 
            p.usePluginContext(data, overlaySettings(settings, p))
        );

        const drawImageAt = useCallback((frameIdx: number) => {
            if (!data) return null;
            const moduleSettings = settings.moduleSettings || defaultModuleSettings;
            if (!backgroundImage) return null;

            const compositeCanvas = document.createElement('canvas');
            compositeCanvas.width = backgroundImage.width;
            compositeCanvas.height = backgroundImage.height;
            const ctx = compositeCanvas.getContext('2d');
            if (!ctx) return null;

            // moduleSettings.showBackground 값에 따라 배경 출력 결정
            if (moduleSettings.showBackground !== false) {
                ctx.drawImage(backgroundImage, 0, 0);
            } else {
                ctx.fillStyle = 'black';
                ctx.fillRect(0, 0, compositeCanvas.width, compositeCanvas.height); // Fill with black if no background
            }
            
            // 모든 플러그인의 오버레이를 순차적으로 그림
            drawOverlays(ctx, frameIdx, data, settings, contexts, catalog);

            return compositeCanvas;
        }, [data, settings, contexts, backgroundImage, catalog]);

        useEffect(() => {
            if (!data || !rendererRef.current) return;
            const composite = drawImageAt(currentFrame);
            if (composite) {
                rendererRef.current.updateLayout(composite.width, composite.height);
                rendererRef.current.drawImage(composite);
            }
        }, [data, currentFrame, drawImageAt]);

        return (
            <Div style={{ width: '100%', height: '100%', position: 'relative' }}>
                <CanvasRenderer ref={rendererRef} style={{ position: 'absolute', top: 0, left: 0 }} />
            </Div>
        );
    };

    const VideoSettings: React.FC<AnalysisSettingsProps<Record<string, any>>> = (props) => {
        const { t } = useTranslation();
        const { data, settings, onSettingsChange } = props;
        const [isExporting, setIsExporting] = useState(false);
        const catalog = useOverlayCatalog();
        const moduleSettings = settings.moduleSettings || defaultModuleSettings;

        const contexts = plugins.map(p => 
            p.usePluginContext(data, overlaySettings(settings, p))
        );

        const drawImageAt = async (frameIdx: number) => {
            if (!data) return null;
            const frame = await data.acquireVideoFrame(frameIdx);
            const backgroundImage = frame?.image;
            if (!backgroundImage) return null;

            const compositeCanvas = document.createElement('canvas');
            compositeCanvas.width = backgroundImage.width;
            compositeCanvas.height = backgroundImage.height;
            const ctx = compositeCanvas.getContext('2d');
            if (!ctx) { frame?.release(); return null; }

            try {
                if (moduleSettings.showBackground !== false) {
                    ctx.drawImage(backgroundImage, 0, 0);
                } else {
                    ctx.fillRect(0, 0, compositeCanvas.width, compositeCanvas.height);
                }
            } finally { frame?.release(); }
            drawOverlays(ctx, frameIdx, data, settings, contexts, catalog);
            return compositeCanvas;
        };

        const handleExportVideo = async () => {
            if (!data || isExporting) return;
            setIsExporting(true);
            try {
                await data.waitForVideo?.();
                const frameCnt = data.getFrameCnt?.() || 0;
                const fps = data.getVideoMetadata?.(0)?.fps || 30;
                await exportVideo(drawImageAt, frameCnt, { fps, name: `${moduleId}_${Date.now()}.mp4` });
            } catch (error) {
                console.error("Video export failed", error);
            } finally {
                setIsExporting(false);
            }
        };

        return (
            <Div className="flex-view video-module-settings" style={{ flexDirection: 'column', gap: '10px' }}>
                <Button
                    onClick={handleExportVideo}
                    disabled={isExporting || !data}
                    style={{ margin: 0, padding: '8px 15px', width: '100%', cursor: isExporting || !data ? 'not-allowed' : 'pointer' }}
                >
                    {isExporting ? t('common.saving', '저장 중...') : t('common.saveVideo', '비디오 저장')}
                </Button>
                <InputCheckbox
                    label={t('settings.showBackground', '배경 이미지 표시')}
                    checked={moduleSettings.showBackground !== false}
                    onChange={(e) => onSettingsChange({
                        ...settings,
                        moduleSettings: { ...moduleSettings, showBackground: e.target.checked }
                    })}
                    style={{ fontWeight: 'bold', }}
                />
                {[...plugins, ...catalog.external].filter(p => !catalog.disabled.includes(p.type)).map(p => (
                    <OverlaySettings key={p.type} overlay={p} {...props} />
                ))}
            </Div>
        );
    };

    const defaultSettings = plugins.reduce((acc, p) => ({
        ...acc,
        [p.type]: p.defaultSettings,
    }), { moduleSettings: defaultModuleSettings });

    // 플러그인들의 로케일 정보를 하나로 통합
    const aggregatedLocales: Record<string, any> = {
        en: {
            ...overlayRequirementLocales.en,
            analysisTools: { "common-video": "Video" },
            settings: { showBackground: "Show Background Image", showOverlay: "Show on Video", shapeColor: "Color" }
        },
        ko: {
            ...overlayRequirementLocales.ko,
            analysisTools: { "common-video": "동영상" },
            settings: { showBackground: "배경 이미지 표시", showOverlay: "영상에 표시", shapeColor: "색상" }
        }
    };

    plugins.forEach(p => {
        if (p.locales) {
            Object.entries(p.locales).forEach(([lng, res]) => {
                if (!aggregatedLocales[lng]) aggregatedLocales[lng] = {};
                // 각 섹션별(analysisTools, settings, analysisLabels 등)로 병합
                Object.keys(res).forEach(section => {
                    aggregatedLocales[lng][section] = {
                        ...(aggregatedLocales[lng][section] || {}),
                        ...res[section]
                    };
                });
            });
        }
    });

    return {
        type: moduleId,
        title: moduleTitle,
        View: VideoView,
        Settings: VideoSettings,
        defaultSettings,
        locales: aggregatedLocales,
        init: (context) => {
            plugins.forEach(p => {
                p.init?.({
                    data: context.data,
                    settings: context.settings[p.type] ?? p.defaultSettings
                });
            });
        },
        cleanup: () => {
            plugins.forEach(p => p.cleanup?.());
        }
    };
}

/**
 * 여러 플러그인을 조립하기 위한 빌더 클래스
 */
export class VideoModuleBuilder {
    private plugins: VideoModulePlugin<any, any>[] = [];

    addPlugin<TSettings, TContext>(plugin: VideoModulePlugin<TSettings, TContext>) {
        this.plugins.push(plugin);
        return this;
    }

    build(): AnalysisModule<Record<string, any>> {
        return createVideoModule(this.plugins, 'common-video', 'common-video'); // Use ID as title for translation key lookup
    }
}
