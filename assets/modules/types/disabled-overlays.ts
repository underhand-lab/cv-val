import { createContext, useContext } from 'react';

/** 사용자가 설정에서 제거한 오버레이 ID. 앱이 모든 영상 패널에 제공합니다. */
export const DisabledOverlaysContext = createContext<readonly string[]>([]);

export const useDisabledOverlays = () => useContext(DisabledOverlaysContext);
