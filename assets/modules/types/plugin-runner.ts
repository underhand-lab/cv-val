import { createContext, useContext } from 'react';

/** 앱이 모듈에 제공하는 2차 분석 플러그인 실행 기능. 실행 위치(네이티브/브라우저)는 앱이 결정합니다. */
export interface PluginRunner {
    /** 플러그인 입력으로 쓸 1차 분석 결과가 있는지 여부 */
    available: boolean;
    busy: boolean;
    run(ids: readonly string[]): Promise<void>;
}

export const PluginRunnerContext = createContext<PluginRunner | null>(null);

export const usePluginRunner = () => useContext(PluginRunnerContext);
