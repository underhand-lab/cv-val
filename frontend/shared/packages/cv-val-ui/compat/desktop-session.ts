import type { VideoSessionInfo } from '@shared/video-core';
import type { CVValData } from '@backend/cv-val/core/data/cvval-data';
import type { UnifiedHeader } from '../../../../../backend/javascript/packages/cv-val/compat/format';

export interface CompatibilitySession {
    id: string;
    video?: VideoSessionInfo;
    entries: string[];
    header?: UnifiedHeader;
}

interface DesktopCompatibility {
    open(file: File, sourcePath?: string): Promise<CompatibilitySession>;
    pipeline(id: string): Promise<string | undefined>;
    read(id: string, index: number): Promise<Uint8Array<ArrayBuffer>>;
    close(id: string): void;
    save(id: string, name: string, header: Partial<UnifiedHeader>, analyses: { type: string; bytes: Uint8Array }[], pipeline?: string): Promise<void>;
}

export function desktopCompatibility() {
    return (window as Window & { api?: { compat?: DesktopCompatibility } }).api?.compat;
}

export async function saveCompatibilityFile(session: CompatibilitySession, data: CVValData, pipeline?: string) {
    const api = desktopCompatibility();
    if (!api) throw new Error('Desktop compatibility session is unavailable');
    const analyses = await Promise.all([...data.getDataStore().getEntries()].map(async ([type, entry]) => ({
        type, bytes: new Uint8Array(await (await entry.toBlob(true) as Blob).arrayBuffer()),
    })));
    await api.save(session.id, data.getName(), {
        videoMetadata: data.getAllVideoMetadata(),
        events: data.timelineEvents,
        hiddenEventFrames: data.hiddenEventFrames,
        analysisTools: data.getPluginResults(),
    }, analyses, pipeline);
}
