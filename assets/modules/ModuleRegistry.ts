import type { AnalysisModule } from '@modules/types/analysis-module';
import GraphModule from '@modules/GraphModule';
import TableModule from '@modules/TableModule';
import Pose3DVideoModule from './Pose3DVideoModule';
import VideoPanelModule from './VideoPanelModule';
import { EDIT_TRACK_BALL_MODULE, EDIT_TRACK_BAT_MODULE } from './TrackEditorModules';

export const ALL_AVAILABLE_MODULES: Record<string, AnalysisModule<any>> = {
    "Video": VideoPanelModule,
    "Pose 3D": Pose3DVideoModule, // Pose 3D는 Pose 데이터가 있을 때만 유의미하지만, 모듈 자체는 항상 사용 가능
    "Graph": GraphModule,
    "Table": TableModule,
    "EditTrackBall": EDIT_TRACK_BALL_MODULE,
    "EditTrackBat": EDIT_TRACK_BAT_MODULE,
};
