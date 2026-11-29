import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '@shared/utils/i18n';
import { Button, Div, vars, uiTokens } from "@shared/bridges/UIBridge";
import { AnalysisModule } from '@cv-val/gui/types/analysis-module';
import { GenericPanelLayout, GenericPanelLayoutHandle } from '@packages/panel-layout/components/GenericPanelLayout';
import ModuleContainerItem, { registeredModuleTypes } from '@cv-val/gui/component/panel-module-container/PanelModuleContainerItem';
import { usePanelStorage, getModuleType } from '../../hooks/usePanelStorage';

interface Props {
  modules: AnalysisModule<any>[];
  moduleRegistry: Record<string, any>; // 모듈 복원을 위해 필요
  data: any;
  currentFrame: number;
  onNextFrame?: () => void;
  onCandidateSelect?: (frameIdx: number, candidateIdx: number, type?: string) => void;
  onReorderModules?: (newModules: AnalysisModule<any>[]) => void;
  onAddModule?: () => Promise<AnalysisModule | undefined>; // 아이템 생성 후 반환받아 위치 및 포커스 처리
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
}) => {
  const { t } = useTranslation();
  const layoutRef = useRef<GenericPanelLayoutHandle<AnalysisModule<any>>>(null);
  const [settingsOpenMap, setSettingsOpenMap] = useState<Record<string, boolean>>({});

  const [isNarrow, setIsNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 500);
  
  // 패널 레이아웃 복원 및 저장 로직을 커스텀 훅으로 분리
  const { injectedLayout, handleLayoutChange, settingsMap, handleSettingsChange } = usePanelStorage(modules, moduleRegistry, onReorderModules, layoutRef);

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

  const handleToggleSettings = (id: string) => {
    setSettingsOpenMap(prev => ({ ...prev, [id]: !prev[id] }));
  };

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
    return t(`analysisTools.${moduleType}`, module.title);
  };

  const renderSettingsButton = (id: string) => (
    <Button
      type="button"
      variant="icon"
      aria-label={t('settings.title')}
      aria-expanded={!!settingsOpenMap[id]}
      style={{ display: 'flex', alignItems: 'center' }}
      onClick={(event) => {
        event.stopPropagation();
        handleToggleSettings(id);
      }}
    >
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
        <path d="M10 3h4l.6 2.6 1.7 1 2.6-.8 2 3.4-2 1.8v2l2 1.8-2 3.4-2.6-.8-1.7 1L14 21h-4l-.6-2.6-1.7-1-2.6.8-2-3.4 2-1.8v-2l-2-1.8 2-3.4 2.6.8 1.7-1z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    </Button>
  );

  return (
    <GenericPanelLayout
      ref={layoutRef}
      items={modules}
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
          <span style={{ fontSize: uiTokens.fontSize.compact, color: vars.text, fontWeight: isActive ? 'bold' : 'normal' }}>
            {getModuleTitle(module)}
          </span>
          {isActive && renderSettingsButton(id)}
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
      renderItem={(module, id) => (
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
