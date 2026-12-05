import type { CVValData } from "@backend/cv-val/core/data/cvval-data";
import type { IAnalysisTool } from "@backend/cv-val/core/data/cvval-types";
import featureName from "@cv-val-ui/compat/pose/constant";
import { PoseData } from "@cv-val-ui/compat/pose/core/pose-data";

export abstract class PoseAnalysisTool implements IAnalysisTool {
    abstract name: string;

    protected data: Record<string, (number | null)[]> | null = null;

    setData(data: CVValData) {
        if (!data || !data.exist(featureName)) return;
        const poseData = data.get(featureName) as PoseData;

        this.data = this.calc(poseData);
    }

    getResult(idx: number): Record<string, number | null> | null {
        if (this.data == null) return null;
        const ret: Record<string, number | null> = {};
        for (const key of Object.keys(this.data)) {
            ret[key] = this.data[key][idx];
        }
        return ret;
    }

    getResults(): Record<string, (number | null)[]> | null {
        return this.data;
    }
    
    abstract calc(data: PoseData): Record<string, (number | null)[]>;


}