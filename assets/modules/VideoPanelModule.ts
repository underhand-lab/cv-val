import { VideoModuleBuilder } from '@modules/VideoModule';
import { VIDEO_OVERLAYS } from './OverlayRegistry';

const VideoPanelModule = VIDEO_OVERLAYS
    .reduce((builder, overlay) => builder.addPlugin(overlay), new VideoModuleBuilder())
    .build();

export default VideoPanelModule;
