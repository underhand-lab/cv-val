import type { InstalledModel, ModelListing } from '@shared/models/contract';
import { listBundledPipelines } from './bundled-pipelines';

export function mergeModelCatalog(defaults: ModelListing[], remote: ModelListing[]): ModelListing[] {
    const keys = new Set(defaults.filter(model => model.available !== false).map(model => `${model.id}@${model.version}`));
    return [...defaults.filter(model => model.available !== false), ...remote.filter(model => !keys.has(`${model.id}@${model.version}`))];
}

export function listAnalysisModels(installed: readonly InstalledModel[] = []): Record<string, Record<string, string>> {
    const models = new Map(listBundledPipelines().filter(model => model.bundled && model.available)
        .map(model => [model.id, model.label]));
    for (const model of installed) {
        if (!model.pipeline) continue;
        const labels = Object.values(model.targets).map(target => target.label).join(', ');
        models.set(model.id, `${model.label} · ${labels}`);
    }
    return models.size ? { pipeline: Object.fromEntries(models) } : {};
}
