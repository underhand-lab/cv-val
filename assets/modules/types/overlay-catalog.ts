import { createContext, useContext } from 'react';
import type { VideoModulePlugin } from '@modules/VideoModule';

/** 앱이 모든 영상 패널에 제공하는 오버레이 상태 */
export interface OverlayCatalog {
    /** 사용자가 설정에서 제거한 내장 오버레이 ID */
    disabled: readonly string[];
    /** 설치한 외부 오버레이. `usePluginContext`에서 React 훅을 쓰지 않아야 합니다. */
    external: readonly VideoModulePlugin<any, any>[];
    /** 현재 1차 분석 결과의 대상별 스키마 ID */
    targetSchemas: Readonly<Record<string, string>>;
}

export const OverlayCatalogContext = createContext<OverlayCatalog>({ disabled: [], external: [], targetSchemas: {} });

export const useOverlayCatalog = () => useContext(OverlayCatalogContext);
