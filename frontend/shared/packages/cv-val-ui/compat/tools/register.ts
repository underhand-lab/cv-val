import type { CVValData } from '@backend/cv-val/core/data/cvval-data';
import type { IAnalysisTool } from '@backend/cv-val/core/data/cvval-types';
import * as PoseTools from './pose/tool/index';
import { BallAnalysisTool } from './track-ball/video-tool/analysis';
import { BatAnalysisTool } from './track-bat/video-tool/analysis';

const tools: ReadonlyMap<string, readonly { id: string; tool: IAnalysisTool }[]> = new Map([
    ['pose', [
        { id: 'pose-angle', tool: new PoseTools.AngleAnalysisTool() },
        { id: 'pose-angle-velocity', tool: new PoseTools.AngleVelocityAnalysisTool() },
        { id: 'pose-joint-velocity', tool: new PoseTools.VelocityAnalysisTool() },
        { id: 'pose-joint-height', tool: new PoseTools.HeightAnalysisTool() },
        { id: 'pose-grf', tool: new PoseTools.GRFAnalysisTool() },
    ]],
    ['ball', [{ id: 'ball-speed-angle', tool: new BallAnalysisTool() }]],
    ['bat', [{ id: 'bat-bbox-series', tool: new BatAnalysisTool() }]],
]);

export function registerAnalysisTools(data: CVValData, type: string) {
    const registered = tools.get(type)?.filter(({ id }) => !data.getPluginResult(id)) ?? [];
    if (registered.length) data.addAnalysisTools(type, registered.map(({ tool }) => tool));
}
