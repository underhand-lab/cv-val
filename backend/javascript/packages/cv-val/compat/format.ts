export const legacyTypes = { '.cvp': 'pose', '.cvbl': 'ball', '.cvbt': 'bat' } as const;
export type LegacyType = typeof legacyTypes[keyof typeof legacyTypes];
export interface UnifiedHeader {
    videoMetadata: unknown[];
    videoSize: number;
    pipelineSize?: number;
    analyses: { type: string; size: number }[];
    version?: string;
    events?: unknown;
    hiddenEventFrames?: unknown;
    analysisTools?: unknown;
}
