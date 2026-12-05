export interface VideoSessionMetadata {
    width: number;
    height: number;
    fps: number;
    duration: number;
    frameCount: number;
    backend?: 'ffmpeg' | 'mediabunny' | 'wasm' | 'webcodecs';
    decodingDevice?: 'cpu' | 'unknown';
    decodingOutput?: 'rgb24-cache' | 'image-bitmap';
}
