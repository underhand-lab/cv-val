import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { NavButton } from '@apps/common/navigation-types';
import ModelPackageIcon, { type ModelIconSource } from '@apps/models/ModelPackageIcon';
import PoloIcon, { type PoloIconName } from './PoloIcon';
import SearchableSelect, { type SearchableSelectHandle } from '@shared/components/SearchableSelect';

export type PoloAction = NavButton & { icon: PoloIconName; id?: string; disabled?: boolean; hint?: string; packageIcon?: ModelIconSource };

interface Props {
    modules: readonly { id: string; name: string }[];
    commands: readonly { id: string; name: string; action(): void }[];
    onAdd(id: string): void;
    onDismissSearch(): void;
    searchRef: RefObject<SearchableSelectHandle | null>;
    actions: readonly PoloAction[];
}

export default function PoloHeader({ modules, commands, onAdd, onDismissSearch, searchRef, actions }: Props) {
    const { t } = useTranslation();
    const moduleEntries = modules.map(({ id, name }) => ({ id, label: name, value: `module:${id}`, run: () => onAdd(id) }));
    const commandEntries = commands.map(({ id, name, action }) => ({ id, label: name, value: `command:${id}`, run: action }));
    const entries = [...commandEntries, ...moduleEntries];
    const viewport = useRef<HTMLElement>(null);
    const items = useRef<HTMLDivElement>(null);
    const [edges, setEdges] = useState({ left: false, right: false });
    const measure = useCallback(() => {
        const bar = viewport.current;
        if (!bar) return;
        const left = bar.scrollLeft > 1;
        const right = bar.scrollWidth - bar.clientWidth - bar.scrollLeft > 1;
        setEdges(previous => previous.left === left && previous.right === right ? previous : { left, right });
    }, []);

    useEffect(() => {
        const bar = viewport.current;
        const content = items.current;
        if (!bar || !content) return;
        const observer = new ResizeObserver(measure);
        observer.observe(bar);
        observer.observe(content);
        measure();
        return () => observer.disconnect();
    }, [measure]);

    const scroll = (direction: -1 | 1) => {
        const bar = viewport.current;
        if (!bar) return;
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        bar.scrollBy({ left: direction * Math.max(bar.clientWidth - 36, 36), behavior: reduceMotion ? 'auto' : 'smooth' });
    };

    return (
        <div className="polo-header">
            <SearchableSelect className="polo-module-search" role="search" searchRef={searchRef} onDismiss={onDismissSearch}
                placeholder={t('navigation.searchWorkspace')}
                ariaLabel={query => t(query.startsWith('>') ? 'navigation.searchModule' : 'navigation.searchWorkspace')}
                getSections={query => {
                    const modulesOnly = query.startsWith('>');
                    const term = (modulesOnly ? query.slice(1) : query).trim().toLocaleLowerCase();
                    const options = (modulesOnly ? moduleEntries : entries).filter(({ id, label }) =>
                        label.toLocaleLowerCase().includes(term) || id.toLocaleLowerCase().includes(term));
                    return [{ options }];
                }}
                onChange={value => entries.find(entry => entry.value === value)?.run()} />
            <div className="polo-workspace-toolbar">
                <nav ref={viewport} className="polo-workspace-actions" aria-label={t('navigation.workspaceActions')}
                    onScroll={measure} onWheel={event => {
                        const bar = event.currentTarget;
                        if (!event.deltaX && bar.scrollWidth > bar.clientWidth) bar.scrollLeft += event.deltaY;
                    }}>
                    <div ref={items} className="polo-workspace-action-items">
                        {actions.map(({ name, action, icon, id, disabled, hint, packageIcon }) => (
                            <button className="polo-playback-icon" key={id ?? icon} type="button"
                                aria-label={name} title={hint ?? name} disabled={disabled} onClick={action}>
                                {packageIcon ? <ModelPackageIcon model={packageIcon} fallback={<PoloIcon name={icon} />} /> : <PoloIcon name={icon} />}
                            </button>
                        ))}
                    </div>
                </nav>
                {edges.left && <button type="button" className="polo-toolbar-edge is-left"
                    aria-label={t('navigation.scrollFavoritesLeft')} onClick={() => scroll(-1)}>
                    <span aria-hidden="true">‹</span>
                </button>}
                {edges.right && <button type="button" className="polo-toolbar-edge is-right"
                    aria-label={t('navigation.scrollFavoritesRight')} onClick={() => scroll(1)}>
                    <span aria-hidden="true">›</span>
                </button>}
            </div>
        </div>
    );
}
