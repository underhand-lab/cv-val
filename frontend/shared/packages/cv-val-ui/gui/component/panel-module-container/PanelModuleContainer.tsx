import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useWorkspacePopup } from './useWorkspacePopup';
import settingsIcon from '@shared/assets/icons/settings.svg';
import slidersIcon from '@shared/assets/icons/sliders.svg';
import '@shared/assets/icons/icon-mask.css';
import { useTranslation } from 'react-i18next';
import i18n from '@shared/utils/i18n';
import { Button, Div, vars, uiTokens } from "@shared/bridges/UIBridge";
import { AnalysisModule } from '@modules/types/analysis-module';
import { GenericPanelLayout, GenericPanelLayoutHandle } from '@underhand-lab/panel-layout';
import '@underhand-lab/panel-layout/style.css';
import ModuleContainerItem, { registeredModuleTypes } from '@cv-val-ui/gui/component/panel-module-container/PanelModuleContainerItem';
import { usePanelStorage } from '../../hooks/usePanelStorage';

interface Props {
  modules: AnalysisModule<any>[];
  moduleRegistry: Record<string, any>; // 모듈 복원을 위해 필요
  data: any;
  currentFrame: number;
  onNextFrame?: () => void;
  onCandidateSelect?: (frameIdx: number, candidateIdx: number, type?: string) => void;
  onReorderModules?: (newModules: AnalysisModule<any>[]) => void;
  onAddModule?: () => Promise<AnalysisModule | undefined>;
  panelHandle?: React.RefObject<GenericPanelLayoutHandle<AnalysisModule> | null>;
  workspaceModules?: {
    has(module: AnalysisModule): boolean;
    render(module: AnalysisModule, id: string): React.ReactNode;
  };
}

const PanelModuleContainer: React.FC<Props> = ({
  modules,
  moduleRegistry,
  data,
  currentFrame,
  onNextFrame,
  onCandidateSelect,
  onReorderModules,
  onAddModule,
  panelHandle,
  workspaceModules,
}) => {
  const { t } = useTranslation();
  const popupOpen = useWorkspacePopup();
  const localLayoutRef = useRef<GenericPanelLayoutHandle<AnalysisModule>>(null);
  const layoutRef = panelHandle ?? localLayoutRef;
  const [settingsOpenMap, setSettingsOpenMap] = useState<Record<string, boolean>>({});

  const [isNarrow, setIsNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 500);
  
  // 패널 레이아웃 복원 및 저장 로직을 커스텀 훅으로 분리
  const { restoring, injectedLayout, handleLayoutChange, settingsMap, handleSettingsChange } = usePanelStorage(modules, moduleRegistry, onReorderModules, layoutRef);

  // 모듈들에 정의된 로케일 정보를 i18n에 동적으로 등록 (첫 렌더링 시점에 동기 등록되도록 함)
  useMemo(() => {
    modules.forEach((module) => {
      const moduleType = module.type;
      const locales = module.locales;
      if (locales && !registeredModuleTypes.has(moduleType)) {
        Object.entries(locales).forEach(([lng, resources]) => {
          i18n.addResourceBundle(lng, 'translation', resources as any, true, true);
        });
        registeredModuleTypes.add(moduleType);
      }
    });
  }, [modules]);

  // 반응형 분할 제한 설정을 위한 윈도우 리사이즈 감지
  useEffect(() => {
    const handleResize = () => {
      setIsNarrow(window.innerWidth < 500);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // 폰 세로모드와 같이 극단적으로 가로가 좁은 환경(500px 미만)에서만 분할을 1로 제한합니다.
  // 그 외의 환경(태블릿, 데스크탑 등)에서는 제약 없이 분할할 수 있도록 설정합니다.
  const maxColumns = isNarrow ? 1 : undefined; 
  const maxRows = isNarrow ? 1 : undefined;

  // 모듈 ID에서 타입을 추출하고 번역된 제목을 반환하는 헬퍼 함수
  const getModuleTitle = (module: AnalysisModule<any>) => {
    const moduleType = module.type;
    return workspaceModules?.has(module) ? t(module.title) : t(`analysisTools.${moduleType}`, module.title);
  };

  const renderSettingsButton = (id: string, isActive = true, icon = settingsIcon) => (
    <Button
      type="button"
      variant="icon"
      className="panel-layout-icon-button"
      aria-label={t('settings.title')}
      aria-expanded={!!settingsOpenMap[id]}
      style={{ display: 'flex', alignItems: 'center' }}
      onClick={(event) => {
        if (isActive) event.stopPropagation();
        setSettingsOpenMap(prev => ({ ...prev, [id]: !isActive || !prev[id] }));
      }}
    >
      <span aria-hidden="true" className="asset-icon" style={{
        width: 14, height: 14, '--icon-mask': `url("${icon}")`,
      } as React.CSSProperties} />
    </Button>
  );

  if (restoring) return null;

  return (
    <GenericPanelLayout
      addButtonStyle={{ paddingInlineStart: 0 }}
      resizeLocked={popupOpen}
      controlLabels={{ close: t('common.close', 'Close'), add: t('common.addTool', 'Add Tool') }}
      style={{
        '--panel-background': vars.background, '--panel-surface': vars.surface,
        '--panel-box': vars.box, '--panel-text': vars.text,
        '--panel-primary': vars.primary, '--panel-font': vars.font,
      } as React.CSSProperties}
      ref={layoutRef}
      items={modules}
      scrollableItem={workspaceModules?.has}
      onItemInit={(module, id) => {
        module.init?.({ data, settings: settingsMap[id] ?? module.defaultSettings });
      }}
      onItemCleanup={(module) => module.cleanup?.()}
      getItemDeps={(module, id) => [data, settingsMap[id]]}
      onReorderItems={onReorderModules}
      onAddItem={onAddModule}
      layout={injectedLayout}
      onLayoutChangeEnd={handleLayoutChange}
      maxColumns={maxColumns}
      maxRows={maxRows}
      renderTabLabel={(module, isActive, id) => (
        <Div style={{ display: 'flex', alignItems: 'center', gap: uiTokens.space.sm }}>
          <span style={{ fontSize: uiTokens.fontSize.compact, color: vars.text, fontWeight: 'bold' }}>
            {getModuleTitle(module)}
          </span>
          {!workspaceModules?.has(module) && (
            <Div className="panel-layout-tab-action">{renderSettingsButton(id, isActive, slidersIcon)}</Div>
          )}
        </Div>
      )}
      emptyPlaceholder={
        <Div style={{
          flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: vars.text, opacity: 0.5, fontSize: uiTokens.fontSize.mobile
        }}>
          활성화된 분석 도구가 없습니다. 상단 메뉴에서 도구를 추가해주세요.
        </Div>
      }
      renderItem={(module, id) => workspaceModules?.has(module) ? workspaceModules.render(module, id) : (
        <ModuleContainerItem
          module={module}
          id={id}
          data={data}
          currentFrame={currentFrame}
          onNextFrame={onNextFrame}
          onCandidateSelect={onCandidateSelect}
          isSettingsOpen={!!settingsOpenMap[id]}
          settings={settingsMap[id] ?? module.defaultSettings}
          onSettingsChange={(newSettings) => handleSettingsChange(id, newSettings)}
          titleNode={
            <Div style={{ display: 'flex', alignItems: 'center', gap: uiTokens.space.sm, padding: '4px 8px', borderBottom: `1px solid ${vars.surface}` }}>
              <span style={{ fontSize: uiTokens.fontSize.compact, fontWeight: 'bold' }}>{getModuleTitle(module)}</span>
              {renderSettingsButton(id)}
            </Div>
          }
          style={{
            position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
            margin: 0, borderRadius: 0
          }}
        />
      )}
    />
  );
};

export default PanelModuleContainer;
