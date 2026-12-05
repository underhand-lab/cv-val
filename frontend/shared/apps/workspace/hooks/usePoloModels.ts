import { useCallback, useEffect, useMemo, useState } from 'react';
import type { InstalledModel } from '../../../../../backend/javascript/models/shared/contract';
import { getModelStorage } from '@apps/models/desktop';
import { getBundledPipeline, listBundledPipelines } from '@apps/models/bundled-pipelines';
import { listAnalysisModels } from '@apps/models/catalog';
import type { ModelIconSource } from '@apps/models/ModelPackageIcon';

import { useBundledItems } from './useBundledItems';

export const modelFavoriteId = (id: string) => `model:${id}`;

export type ModelFavorite = ModelIconSource & { name: string; target: string };
export type ModelSelection = { target: string; model: string };

export function usePoloModels() {
    const bundles = useBundledItems('models');
    const storage = getModelStorage();
    const [installed, setInstalled] = useState<InstalledModel[]>([]);
    const refresh = useCallback(async () => { setInstalled(await storage.list()); }, [storage]);
    const analysisModels = useMemo(() => listAnalysisModels(installed, bundles.disabled), [installed, bundles.disabled]);
    const modelFavorites = useMemo(() => {
        const models = new Map<string, ModelFavorite>();
        for (const item of listBundledPipelines()) {
            if (!item.bundled || !item.available || bundles.disabled.includes(item.id)) continue;
            const manifest = getBundledPipeline(item.id, item.version)?.manifest;
            const target = item.resultLabels?.[0];
            if (target) models.set(item.id, { id: item.id, name: item.label, version: item.version, target, icon: manifest?.icon });
        }
        for (const item of installed) {
            const target = item.pipeline && Object.keys(item.targets)[0];
            if (target) models.set(item.id, {
                id: item.id, name: item.label, version: item.version, target, installed: true, icon: item.pipeline?.icon,
            });
        }
        return [...models.values()];
    }, [installed, bundles.disabled]);

    useEffect(() => {
        const reload = () => { void refresh().catch(console.error); };
        reload();
        window.addEventListener('focus', reload);
        return () => window.removeEventListener('focus', reload);
    }, [refresh]);

    return { bundles, storage, installed, refresh, analysisModels, modelFavorites };
}
