import type { CVValData } from '@backend/cv-val/core/data/cvval-data';

export interface OverlayPluginRequirement {
    id: string;
    /** 1차 분석 원본이 없는 기존 파일에서 플러그인 결과를 대신하는 도구 */
    legacyTool?: { type: string; name: string };
}

export interface OverlayRequirements {
    /** 필요한 1차 분석 대상 ID */
    targets?: readonly string[];
    /** 필요한 2차 분석 플러그인 */
    plugins?: readonly OverlayPluginRequirement[];
}

export function missingRequirements(data: CVValData, requires: OverlayRequirements) {
    return {
        targets: (requires.targets ?? []).filter(target => !data.exist(target)),
        plugins: (requires.plugins ?? []).filter(({ id, legacyTool }) => !data.getPluginResult(id) &&
            !(legacyTool && data.getAnalysisTool(legacyTool.type, legacyTool.name))).map(({ id }) => id),
    };
}
