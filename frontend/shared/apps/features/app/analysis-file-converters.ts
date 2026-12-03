import { FEATURE_REGISTRY, type FeatureConfig } from '@apps/FeatureRegistry';
import { CVValData } from '@backend/cv-val/core/data/cvval-data';
import type { IAnalysisData } from '@backend/cv-val/core/data/cvval-types';
import type { VideoMetadata } from '@backend/cv-val/core/types/video-metadata';
import { loadCVValFromFile } from '@cv-val/gui/browser/cvval-file-handler';

type LoadVideo = Parameters<typeof loadCVValFromFile>[2];
type AnalysisFileConverter = (file: File, loadVideo: LoadVideo) => Promise<CVValData>;
interface LegacyAnalysisData extends IAnalysisData {
    loadFromFile(file: File): Promise<void>;
    getVideoMetadata(index: number): VideoMetadata | undefined;
}

function createLegacyConverter(type: string, { DataClass, tools }: FeatureConfig): AnalysisFileConverter {
    return async (file) => {
        const analysis: LegacyAnalysisData = new DataClass();
        await analysis.loadFromFile(file);

        const metadata: VideoMetadata[] = [];
        for (let index = 0; ; index++) {
            const video = analysis.getVideoMetadata(index);
            if (!video) break;
            metadata.push(video);
        }

        const data = new CVValData();
        data.setName(file.name);
        data.setAllVideoMetadata(metadata);
        data.set(type, analysis);
        data.addAnalysisTools(type, tools);
        return data;
    };
}

const converters = new Map<string, AnalysisFileConverter>(
    Object.entries(FEATURE_REGISTRY).map(([type, config]) => [
        config.extension.toLowerCase(), createLegacyConverter(type, config),
    ]),
);

converters.set('.cvval', async (file, loadVideo) => {
    const data = new CVValData();
    await loadCVValFromFile(file, FEATURE_REGISTRY, loadVideo, data);
    data.setName(file.name);
    return data;
});

export const ANALYSIS_FILE_EXTENSIONS = [...converters.keys()];

export async function convertAnalysisFile(file: File, loadVideo: LoadVideo): Promise<CVValData> {
    const extension = /\.[^.]+$/.exec(file.name)?.[0].toLowerCase();
    const convert = extension && converters.get(extension);
    if (!convert) throw new Error(`Unsupported analysis file extension: ${extension ?? '(none)'}`);
    return convert(file, loadVideo);
}
