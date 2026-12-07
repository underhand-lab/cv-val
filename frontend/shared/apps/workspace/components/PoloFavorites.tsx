import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import PoloSettingsListRow from './PoloSettingsListRow';
import type { PoloModuleOption } from '../hooks/usePoloModuleCatalog';
import ModelPackageIcon from '@apps/models/ModelPackageIcon';
import { modelFavoriteId, type ModelFavorite } from '../hooks/usePoloModels';
import PoloIcon, { type PoloIconName } from './PoloIcon';

const storageKey = 'cvval_workspace_favorites';
const defaultFavorites = ['settings', 'analysis', 'load', 'save'] as const;
const actions = [
    { id: 'settings', label: 'settings.title' },
    { id: 'analysis', label: 'navigation.newAnalysis' },
    { id: 'load', label: 'navigation.load' },
    { id: 'save', label: 'navigation.save' },
] as const;

export const moduleFavoriteId = (id: string) => `module:${id}`;

export function usePoloFavorites() {
    const [favorites, setFavorites] = useState<string[]>(() => {
        try {
            const stored = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
            if (Array.isArray(stored)) return [...new Set((stored.filter(id => typeof id === 'string') as string[])
                .filter(id => id !== 'savePipeline'))];
        } catch { /* Use defaults if preferences are unavailable. */ }
        return [...defaultFavorites];
    });

    useEffect(() => {
        try { localStorage.setItem(storageKey, JSON.stringify(favorites)); } catch { /* Keep in-memory preferences. */ }
    }, [favorites]);

    const toggle = (id: string) => {
        setFavorites(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
    };

    const remove = (id: string) => {
        setFavorites(current => current.includes(id) ? current.filter(item => item !== id) : current);
    };

    return { favorites, toggle, remove };
}

interface FavoriteOption {
    id: string;
    name: string;
    icon: PoloIconName;
    unavailable?: boolean;
    model?: ModelFavorite;
}

interface Props {
    selected: readonly string[];
    modules: readonly PoloModuleOption[];
    models: readonly ModelFavorite[];
    onToggle(id: string): void;
}

const favoriteTabs = [
    { id: 'added', label: 'settings.favoritesAdded', pinned: true },
    { id: 'available', label: 'settings.favoritesAvailable', pinned: false },
] as const;

type FavoriteTab = (typeof favoriteTabs)[number]['id'];

export default function PoloFavorites({ selected, modules, models, onToggle }: Props) {
    const { t } = useTranslation();
    const listId = useId();
    const [activeTab, setActiveTab] = useState<FavoriteTab>('added');
    const options: FavoriteOption[] = [
        ...actions.map(({ id, label }) => ({ id, name: t(label), icon: id })),
        ...modules.map(({ id, name, icon, available }) => ({ id: moduleFavoriteId(id), name, icon, unavailable: !available })),
        ...models.map(model => ({ id: modelFavoriteId(model.id), name: model.name, icon: 'models' as const, model })),
    ];

    return (
        <section className="polo-favorites" aria-labelledby={`${listId}-title`}>
            <h3 id={`${listId}-title`}>{t('settings.favorites')}</h3>
            <div className="polo-favorite-tabs" role="tablist" aria-labelledby={`${listId}-title`}
                onKeyDown={event => {
                    const next = {
                        ArrowLeft: activeTab === 'added' ? 'available' : 'added',
                        ArrowRight: activeTab === 'added' ? 'available' : 'added',
                        Home: 'added',
                        End: 'available',
                    } as const;
                    if (!Object.hasOwn(next, event.key)) return;
                    event.preventDefault();
                    const tab = next[event.key as keyof typeof next];
                    setActiveTab(tab);
                    document.getElementById(`${listId}-tab-${tab}`)?.focus();
                }}>
                {favoriteTabs.map(({ id, label }) => (
                    <button key={id} id={`${listId}-tab-${id}`} type="button" role="tab"
                        aria-controls={`${listId}-panel-${id}`} aria-selected={activeTab === id}
                        tabIndex={activeTab === id ? 0 : -1} onClick={() => setActiveTab(id)}>
                        {t(label)}
                    </button>
                ))}
            </div>
            {favoriteTabs.map(({ id: tab, pinned }) => {
                const items = options.filter(({ id }) => selected.includes(id) === pinned);
                const label = t(pinned ? 'settings.removeFavorite' : 'settings.addFavorite');
                return (
                    <div key={tab} id={`${listId}-panel-${tab}`} className="polo-settings-list"
                        role="tabpanel" aria-labelledby={`${listId}-tab-${tab}`} hidden={activeTab !== tab} tabIndex={0}>
                        {items.length === 0 && <p>{t('settings.favoritesEmpty')}</p>}
                        <div className="polo-settings-list-items" role="list">
                            {items.map(({ id, name, icon, unavailable, model }, index) => (
                                <PoloSettingsListRow role="listitem" key={id}
                                    icon={<FavoriteIcon icon={icon} model={model} visible={activeTab === tab} />}
                                    action={<button type="button" className="polo-glass-action"
                                        aria-label={`${label}: ${name}`} onClick={event => {
                                            onToggle(id);
                                            if (event.detail !== 0) return;
                                            const list = event.currentTarget.closest<HTMLElement>('[role="tabpanel"]');
                                            requestAnimationFrame(() => {
                                                const buttons = list?.querySelectorAll('button');
                                                const next = buttons?.[Math.min(index, buttons.length - 1)];
                                                (next ?? list)?.focus();
                                            });
                                        }}>
                                        {label}
                                    </button>}>
                                    {name}{unavailable && <small>{t('settings.reloadModule')}</small>}
                                </PoloSettingsListRow>
                            ))}
                        </div>
                    </div>
                );
            })}
        </section>
    );
}


function FavoriteIcon({ icon, model, visible }: { icon: PoloIconName; model?: ModelFavorite; visible: boolean }) {
    const fallback = <PoloIcon name={icon} />;
    return model && visible ? <ModelPackageIcon model={model} fallback={fallback} /> : fallback;
}
