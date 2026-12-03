import { IAnalysisTool } from '@backend/cv-val/core/data/cvval-types';
import { AnalysisModule } from '@cv-val/gui/types/analysis-module';
import { VideoModuleBuilder } from '@cv-val/gui/modules/VideoModule';
import GraphModule from '@cv-val/gui/modules/GraphModule';
import TableModule from '@cv-val/gui/modules/TableModule';
import createEditorModule from '@cv-val/gui/modules/EditorModule';

// Pose 관련
import { PoseData } from '@apps/features/pose/core/pose-data';
import * as PoseAnalysisTool from "@apps/features/pose/tool";
import Pose3DVideoModule from '@apps/features/pose/modules/Pose3DVideoModule';
import { PoseVideoPlugin } from '@apps/features/pose/video-plugin/PoseVideoPlugin';
import { GRFVideoPlugin } from '@apps/features/pose/video-plugin/GRFVideoPlugin';

// Ball 관련
import { TrackBallData } from "@apps/features/track-ball/data/track-ball-data";
import * as BallAnalysis from "@apps/features/track-ball/video-tool/analysis";
import { TrackBallVideoPlugin } from '@apps/features/track-ball/plugin/TrackBallVideoPlugin';

// Bat 관련
import { TrackBatData } from "@apps/features/track-bat/data/track-bat-data";
import * as BatAnalysis from "@apps/features/track-bat/video-tool/analysis";
import { TrackBatVideoPlugin } from '@apps/features/track-bat/video-plugin/TrackBatVideoPlugin';
import { TrackBallEditorPlugin } from '@apps/features/track-ball/editor-plugin/TrackBallEditorPlugin';
import { TrackBatEditorPlugin } from '@apps/features/track-bat/editor-plugin/TrackBatEditorPlugin';

export interface FeatureConfig {
    label: string;
    extension: string;
    description: string;
    DataClass: any;
    tools: IAnalysisTool[];
    hasEditor: boolean;
    defaultConf?: number;
}

export const FEATURE_REGISTRY: Record<string, FeatureConfig> = {
    pose: {
        label: '자세 분석',
        extension: '.cvp',
        description: 'Pose Data File',
        DataClass: PoseData,
        tools: [
            new PoseAnalysisTool.AngleAnalysisTool(),
            new PoseAnalysisTool.AngleVelocityAnalysisTool(),
            new PoseAnalysisTool.VelocityAnalysisTool(),
            new PoseAnalysisTool.HeightAnalysisTool(),
            new PoseAnalysisTool.GRFAnalysisTool(),
        ],
        hasEditor: false,
    },
    ball: {
        label: '공 추적',
        extension: '.cvbl',
        description: 'Track Ball Data File',
        DataClass: TrackBallData,
        tools: [new BallAnalysis.BallAnalysisTool()],
        hasEditor: true,
    },
    bat: {
        label: '배트 추적',
        extension: '.cvbt',
        description: 'Track Bat Data File',
        DataClass: TrackBatData,
        tools: [new BatAnalysis.BatAnalysisTool()],
        hasEditor: true,
    }
};

const UNIVERSAL_VIDEO_MODULE = new VideoModuleBuilder()
    .addPlugin(new PoseVideoPlugin())
    .addPlugin(new GRFVideoPlugin())
    .addPlugin(new TrackBallVideoPlugin())
    .addPlugin(new TrackBatVideoPlugin())
    .build();

const EDIT_TRACK_BALL_MODULE = createEditorModule([new TrackBallVideoPlugin()], [TrackBallEditorPlugin], 'edit-track-ball', 'edit-track-ball');
const EDIT_TRACK_BAT_MODULE = createEditorModule([new TrackBatVideoPlugin()], [TrackBatEditorPlugin], 'edit-track-bat', 'edit-track-bat');

export const ALL_AVAILABLE_MODULES: Record<string, AnalysisModule<any>> = {
    "Video": UNIVERSAL_VIDEO_MODULE,
    "Pose 3D": Pose3DVideoModule, // Pose 3D는 Pose 데이터가 있을 때만 유의미하지만, 모듈 자체는 항상 사용 가능
    "Graph": GraphModule,
    "Table": TableModule,
    "EditTrackBall": EDIT_TRACK_BALL_MODULE,
    "EditTrackBat": EDIT_TRACK_BAT_MODULE,
};
