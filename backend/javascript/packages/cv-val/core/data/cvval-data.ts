import type { VideoMetadata } from '@backend/cv-val/core/types/video-metadata';
import { AnalysisSource, AnalysisType, IAnalysisData, IAnalysisTool } from './cvval-types';
import { CVValImageListManager } from './cvval-image-list-manager';
import { CVValDataStore } from './cvval-data-store';
import { CVValAnalysisToolManager } from './cvval-analysis-tool-manager';
import type { TimelineEvent } from './timeline-event';

export interface VideoFrameLease {
    image: ImageBitmap;
    release(): void;
}

export class CVValData {
    timelineEvents: readonly TimelineEvent[] = [];
    hiddenEventFrames: readonly number[] = [];
    waitForVideo?: () => Promise<void>;
    readFrameTime?: (index: number) => Promise<number>;
    private frameReader?: (index: number) => Promise<ImageBitmap>;
    private leaseReader?: (index: number, signal?: AbortSignal) => Promise<VideoFrameLease>;

    setFrameReader(reader: (index: number) => Promise<ImageBitmap>) {
        this.frameReader = reader;
        this.leaseReader = undefined;
    }

    setFrameLeaseReader(reader: (index: number, signal?: AbortSignal) => Promise<VideoFrameLease>) {
        this.leaseReader = reader;
    }

    async readVideoFrame(index: number): Promise<ImageBitmap | undefined> {
        if (this.leaseReader) {
            const frame = await this.leaseReader(index);
            try { return await createImageBitmap(frame.image); } finally { frame.release(); }
        }
        return this.frameReader ? this.frameReader(index) : this.getRawImgList(0)?.[index] as ImageBitmap | undefined;
    }

    async acquireVideoFrame(index: number, signal?: AbortSignal): Promise<VideoFrameLease | undefined> {
        if (this.leaseReader) return this.leaseReader(index, signal);
        const image = await this.readVideoFrame(index);
        return image && { image, release() {} };
    }

    private name: string = "";
    private videoMetaDataList: VideoMetadata[] = [];

    private imageListManager: CVValImageListManager;
    private dataStoreManager: CVValDataStore;
    private analysisToolManager: CVValAnalysisToolManager;
    private analysisSources = new Map<AnalysisType, AnalysisSource>();
    private resultLabels = new Set<AnalysisType>();
    private pluginResults = new Map<string, Record<string, unknown>>();

    constructor() {
        this.imageListManager = new CVValImageListManager();
        this.dataStoreManager = new CVValDataStore();
        this.analysisToolManager = new CVValAnalysisToolManager(this);
    }

    // Getters for adapter and internal manager access.
    getImageListManager(): CVValImageListManager { return this.imageListManager; }
    getDataStore(): CVValDataStore { return this.dataStoreManager; }
    getAnalysisToolManager(): CVValAnalysisToolManager { return this.analysisToolManager; }

    setName(name: string) { 
        this.name = name.replace(/\.[^/.]+$/, ""); 
    }
    getName(): string { return this.name; }

    // Delegates to ImageListManager
    setRawImgList(imgList: unknown[], _index: number) {
        this.imageListManager.setRawImgList(imgList, _index);
    }

    getRawImgList(idx: number): unknown[] {
        return this.imageListManager.getRawImgList(idx);
    }

    getFrameCnt(): number {
        return this.imageListManager.getFrameCnt();
    }

    setVideoMetadata(videoMetaDataList: VideoMetadata[]) {
        this.videoMetaDataList = videoMetaDataList;
    }

    getVideoMetadata(idx: number): VideoMetadata {
        return this.videoMetaDataList[idx];
    }
    
    getAllVideoMetadata(): VideoMetadata[] {
        return this.videoMetaDataList;
    }

    setAnalysisSource(label: AnalysisType, source: AnalysisSource): void {
        this.analysisSources.set(label, source);
    }

    getAnalysisSource(label: AnalysisType): AnalysisSource | undefined {
        return this.analysisSources.get(label);
    }

    registerResultLabel(label: AnalysisType): void {
        this.resultLabels.add(label);
    }

    getResultLabels(): string[] {
        return [...this.resultLabels];
    }

    setAllVideoMetadata(metadata: VideoMetadata[]) {
        this.videoMetaDataList = metadata;
    }

    /**
     * 데이터를 저장하고 등록된 플러그인을 자동으로 실행합니다.
     */
    set(key: AnalysisType, data: IAnalysisData): void {
        this.dataStoreManager.set(key, data);
        this.analysisSources.delete(key);
        this.resultLabels.add(key);

        this.imageListManager.copyRawImgListFromData(data);
        this.imageListManager.clearRawImgListForData(data);
        this.analysisToolManager.runToolsForType(key);
    }
    
    clearDataStore() { this.dataStoreManager.clear(); this.analysisSources.clear(); this.resultLabels.clear(); this.pluginResults.clear(); }

    setPluginResult(id: string, result: Record<string, unknown>): void {
        if (!/^[a-z0-9][a-z0-9_-]{0,127}$/.test(id) || !result || typeof result !== 'object' || Array.isArray(result)) {
            throw new Error('Invalid analysis plugin result');
        }
        this.pluginResults.set(id, result);
    }

    getPluginResult(id: string): Record<string, unknown> | undefined { return this.pluginResults.get(id); }

    getPluginResults(): Record<string, Record<string, unknown>> { return Object.fromEntries(this.pluginResults); }

    setPluginResults(results: Record<string, Record<string, unknown>>): void {
        const next = new Map<string, Record<string, unknown>>();
        for (const [id, result] of Object.entries(results)) {
            this.validatePluginResult(id, result);
            next.set(id, result);
        }
        this.pluginResults = next;
    }

    removePluginResult(id: string): void { this.pluginResults.delete(id); }

    private validatePluginResult(id: string, result: Record<string, unknown>): void {
        if (!/^[a-z0-9][a-z0-9_-]{0,127}$/.test(id) || !result || typeof result !== 'object' || Array.isArray(result)) {
            throw new Error('Invalid analysis plugin result');
        }
    }

    /**
     * 특정 분석 타입에 대한 데이터 존재 여부를 확인합니다.
     */
    exist(key: AnalysisType): boolean {
        return this.dataStoreManager.exist(key);
    }

    /**
     * 저장된 1차 분석 데이터를 가져옵니다.
     */
    get(key: AnalysisType): IAnalysisData | null {
        return this.dataStoreManager.get(key);
    }

    /**
     * 2차 분석 알고리즘(플러그인)을 추가합니다.
     */
    addAnalysisTool(key: AnalysisType, plugin: IAnalysisTool): void {
        this.analysisToolManager.addTool(key, plugin);
    }

    addAnalysisTools(key: AnalysisType, plugins: IAnalysisTool[]) {
        this.analysisToolManager.addTools(key, plugins);
    }

    getAnalysisTool(type: AnalysisType, name: string) : IAnalysisTool | undefined {
        return this.analysisToolManager.getTool(type, name);
    }

    getAnalysisTools() : Record<string, IAnalysisTool> {
        return this.analysisToolManager.getAllTools();
    }

}
