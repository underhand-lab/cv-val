export interface VideoMetadata {
    fps?: number;
    width?: number;
    height?: number;
    duration?: number;
    [key: string]: unknown;
}
