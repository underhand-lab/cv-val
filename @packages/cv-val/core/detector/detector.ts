export interface IDetector {
    initialize(): Promise<void>;
    cancel?(): void;
    process(image: any, timestampMs?: number): Promise<any>;
}