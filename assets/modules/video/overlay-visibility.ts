import type { VideoModulePlugin } from '@modules/VideoModule';

type Overlay = VideoModulePlugin<any, any>;

export const overlaySettings = (settings: Record<string, any>, overlay: Overlay) =>
    settings[overlay.type] ?? overlay.defaultSettings;

/** 저장된 값이 없는 패널에서는 오버레이를 표시합니다. */
export const isOverlayVisible = (settings: Record<string, any>, overlay: Overlay) =>
    overlaySettings(settings, overlay)[overlay.visibilityKey] !== false;
