import type { InstalledModel, ModelListing } from '../../../../backend/javascript/models/shared/contract';
import { listBundledPipelines } from './bundled-pipelines';

export function mergeModelCatalog(defaults: ModelListing[], remote: ModelListing[]): ModelListing[] {
    const keys = new Set(defaults.filter(model => model.available !== false).map(model => `${model.id}@${model.version}`));
    return [...defaults.filter(model => model.available !== false), ...remote.filter(model => !keys.has(`${model.id}@${model.version}`))];
}

export interface AnalysisModelOption {
    label: string;
    resultLabels: string[];
}

export function listAnalysisModels(installed: readonly InstalledModel[] = [], disabled: readonly string[] = []): Record<string, Record<string, AnalysisModelOption>> {
    const targets: Record<string, Record<string, AnalysisModelOption>> = {};
    for (const model of listBundledPipelines().filter(model => model.bundled && model.available && !disabled.includes(model.id))) {
        const resultLabels = model.resultLabels ?? [];
        for (const target of resultLabels) {
            (targets[target] ??= {})[model.id] = { label: model.label, resultLabels };
        }
    }
    for (const model of installed) {
        if (!model.pipeline) continue;
        const resultLabels = Object.keys(model.targets);
        for (const targetId of resultLabels) {
            const target = model.targets[targetId];
            (targets[targetId] ??= {})[model.id] = {
                label: `${model.label} · ${target.label}`,
                resultLabels,
            };
        }
    }
    return targets;
}
