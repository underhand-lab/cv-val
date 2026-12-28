import type { CVValData } from '@backend/cv-val/core/data/cvval-data';

export interface OverlayPluginRequirement {
    id: string;
    /** 1차 분석 원본이 없는 기존 파일에서 플러그인 결과를 대신하는 도구 */
    legacyTool?: { type: string; name: string };
}

type AllowedSchemas = Readonly<Record<string, readonly string[]>>;

export interface OverlayRequirements {
    /** 필요한 1차 분석 대상 ID */
    targets?: readonly string[];
    /** 필요한 2차 분석 플러그인 */
    plugins?: readonly OverlayPluginRequirement[];
    /** ID별 허용 스키마. 지정하지 않으면 스키마를 확인하지 않습니다. */
    schemas?: { targets: AllowedSchemas; plugins: AllowedSchemas };
}

export function missingRequirements(data: CVValData, requires: OverlayRequirements) {
    return {
        targets: (requires.targets ?? []).filter(target => !data.exist(target)),
        plugins: (requires.plugins ?? []).filter(({ id, legacyTool }) => !data.getPluginResult(id) &&
            !(legacyTool && data.getAnalysisTool(legacyTool.type, legacyTool.name))).map(({ id }) => id),
    };
}

/** 허용 목록에 없는 스키마의 결과 ID. 스키마 정보가 없는 기존 파일의 대상은 공통 형식으로 변환되어 있어 허용합니다. */
export function incompatibleResults(data: CVValData, { schemas }: OverlayRequirements, targetSchemas: Readonly<Record<string, string>>) {
    if (!schemas) return [];
    const targets = Object.entries(schemas.targets)
        .filter(([id, allowed]) => targetSchemas[id] !== undefined && !allowed.includes(targetSchemas[id]));
    const plugins = Object.entries(schemas.plugins).filter(([id, allowed]) => {
        const result = data.getPluginResult(id);
        return result && !allowed.includes(String(result.schemaId));
    });
    return [...targets, ...plugins].map(([id]) => id);
}
