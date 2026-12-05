import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import { ALL_AVAILABLE_MODULES } from '@modules/ModuleRegistry';
import { useModuleLoader } from '@cv-val-ui/gui/hooks/useModuleLoader';
import type { AnalysisModule } from '@modules/types/analysis-module';
import type { PoloIconName } from '../components/PoloIcon';

import { useBundledItems } from './useBundledItems';

const localPluginsKey = 'cvval_local_plugins';
const customPrefix = 'custom:';
const builtinIcons: Record<string, PoloIconName> = {
    Video: 'play',
    'Pose 3D': 'models',
    Graph: 'analysis',
    Table: 'table',
    EditTrackBall: 'ball',
    EditTrackBat: 'bat',
};

type LocalPlugin = { id: string; title: string };

function readLocalPlugins(): LocalPlugin[] {
    try {
        const entries = JSON.parse(localStorage.getItem(localPluginsKey) ?? '[]');
        if (Array.isArray(entries)) {
            return entries.filter(entry => typeof entry?.id === 'string' && typeof entry?.title === 'string');
        }
    } catch { /* The module can be loaded without stored metadata. */ }
    return [];
}

export function usePoloModuleCatalog(
    addBuiltin: (id: string) => AnalysisModule | undefined,
    setModules: Dispatch<SetStateAction<AnalysisModule[]>>,
) {
    const bundles = useBundledItems('modules');
    const { t } = useTranslation();
    const [localPlugins, setLocalPlugins] = useState(readLocalPlugins);
    const savedPlugins = useRef(localPlugins);
    const [loaded, setLoaded] = useState(() => new Map<string, AnalysisModule>());
    const loadModule = useModuleLoader([], plugin => {
        const { id: _id, ...template } = plugin as AnalysisModule & { id?: string };
        const type = typeof template.type === 'string' && template.type.trim() ? template.type : template.title;
        const id = `${customPrefix}${type}`;
        setLoaded(current => new Map(current).set(id, { ...template, type }));
        setLocalPlugins(current => [...current.filter(item => item.id !== type), { id: type, title: template.title }]);
    });

    useEffect(() => {
        if (savedPlugins.current === localPlugins) return;
        savedPlugins.current = localPlugins;
        try {
            localStorage.setItem(localPluginsKey, JSON.stringify(localPlugins));
        } catch { /* Loading does not depend on storage availability. */ }
    }, [localPlugins]);

    const installedModules = localPlugins.map(({ id, title }) => ({
        id: `${customPrefix}${id}`, name: title, icon: 'module' as const,
        available: loaded.has(`${customPrefix}${id}`),
    }));
    const bundledModules = Object.keys(ALL_AVAILABLE_MODULES).map(id => ({
        id, name: t(`analysisTools.${id.toLowerCase()}`, id),
        icon: builtinIcons[id] ?? 'module', available: !bundles.disabled.includes(id), bundled: true,
    }));
    const catalog = [...bundledModules.filter(module => module.available), ...installedModules];

    const removeModule = (id: string) => {
        if (Object.hasOwn(ALL_AVAILABLE_MODULES, id)) {
            bundles.setEnabled(id, false);
            return;
        }
        setLocalPlugins(current => current.filter(entry => `${customPrefix}${entry.id}` !== id));
        setLoaded(current => {
            const next = new Map(current);
            next.delete(id);
            return next;
        });
    };

    const addModule = (id: string) => {
        if (Object.hasOwn(ALL_AVAILABLE_MODULES, id)) return bundles.disabled.includes(id) ? undefined : addBuiltin(id);
        const template = loaded.get(id) ?? loaded.get(`${customPrefix}${id}`);
        if (!template) return;
        const module = { ...template };
        setModules(current => [...current, module]);
        return module;
    };

    return { catalog, installedModules, bundledModules, restoreModule: (id: string) => bundles.setEnabled(id, true), addModule, loadModule, removeModule };
}

export type PoloModuleOption = ReturnType<typeof usePoloModuleCatalog>['catalog'][number];
