import type { UnifiedHeader } from '../../../backend/javascript/packages/cv-val/compat/format';

export const compatIpc = {
    open: 'compat:open',
    pipeline: 'compat:pipeline',
    read: 'compat:read',
    close: 'compat:close',
    save: 'compat:save',
} as const;

export type SaveCompatibilityArgs = [
    id: string,
    name: string,
    header: Partial<UnifiedHeader>,
    analyses: { type: string; bytes: Uint8Array }[],
    pipelineResult?: string,
];
