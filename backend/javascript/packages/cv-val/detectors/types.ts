export interface BallEngineCandidate {
    bbox: [number, number, number, number];
    confidence: number;
    classId: number;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
}

export interface BatDetectedObject {
    bbox: [number, number, number, number];
    confidence: number;
    classId?: number; // Optional, as it's filtered by batClassId
    maskConfidenceMap: number[][]; // Specific to bat detection
    outline?: [number, number][]; // 원본 영상 좌표의 시계 방향 외곽선 (bat.mask.v1)
}

export type ImageSource = HTMLCanvasElement | HTMLImageElement | HTMLVideoElement | ImageBitmap | OffscreenCanvas;
