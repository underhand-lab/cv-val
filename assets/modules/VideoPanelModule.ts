import { VideoModuleBuilder } from '@modules/VideoModule';
import { PoseVideoPlugin } from './video/PoseVideoPlugin';
import { GRFVideoPlugin } from './video/GRFVideoPlugin';
import { TrackBallVideoPlugin } from './video/TrackBallVideoPlugin';
import { TrackBatVideoPlugin } from './video/TrackBatVideoPlugin';

const VideoPanelModule = new VideoModuleBuilder()
    .addPlugin(new PoseVideoPlugin())
    .addPlugin(new GRFVideoPlugin())
    .addPlugin(new TrackBallVideoPlugin())
    .addPlugin(new TrackBatVideoPlugin())
    .build();

export default VideoPanelModule;
