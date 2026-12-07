import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { NavButton } from '@apps/common/navigation-types';
import ModelPackageIcon, { type ModelIconSource } from '@apps/models/ModelPackageIcon';
import PoloIcon, { type PoloIconName } from './PoloIcon';
import type { SearchableSelectHandle } from '@shared/components/SearchableSelect';
import WorkspaceCommandSearch, { type CommandShortcut } from './WorkspaceCommandSearch';

export type PoloAction = NavButton & { icon: PoloIconName; id?: string; disabled?: boolean; hint?: string; packageIcon?: ModelIconSource };

interface Props {
    modules: readonly { id: string; name: string }[];
    commands: readonly CommandShortcut[];
    onExecute(command: string): void;
    onAdd(id: string): void;
    onDismissSearch(): void;
    searchRef: RefObject<SearchableSelectHandle | null>;
    actions: readonly PoloAction[];
}

export default function PoloHeader({ modules, commands, onAdd, onExecute, onDismissSearch, searchRef, actions }: Props) {
    const { t } = useTranslation();
    const viewport = useRef<HTMLElement>(null);
    const items = useRef<HTMLDivElement>(null);
    const scrollFrame = useRef<number | null>(null);
    const [edges, setEdges] = useState({ left: false, right: false });
    const measure = useCallback(() => {
        const bar = viewport.current;
        if (!bar) return;
        const next = {
            left: bar.scrollLeft > 1,
            right: bar.scrollWidth - bar.clientWidth - bar.scrollLeft > 1,
        };
        setEdges(previous => previous.left === next.left && previous.right === next.right ? previous : next);
    }, []);

    useEffect(() => {
        const bar = viewport.current;
        const content = items.current;
        if (!bar || !content) return;
        const observer = new ResizeObserver(measure);
        observer.observe(bar);
        observer.observe(content);
        measure();
        return () => {
            observer.disconnect();
            if (scrollFrame.current !== null) cancelAnimationFrame(scrollFrame.current);
        };
    }, [measure]);

    const scroll = (direction: -1 | 1) => {
        const bar = viewport.current;
        if (!bar) return;
        const firstItem = items.current?.firstElementChild as HTMLElement | null;
        const gap = items.current ? parseFloat(getComputedStyle(items.current).columnGap) || 0 : 0;
        const step = (firstItem?.getBoundingClientRect().width ?? 36) + gap;
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const start = bar.scrollLeft;
        const target = Math.max(0, Math.min(bar.scrollWidth - bar.clientWidth, start + direction * step));
        if (reduceMotion) {
            bar.scrollLeft = target;
            return;
        }

        if (scrollFrame.current !== null) cancelAnimationFrame(scrollFrame.current);
        const startedAt = performance.now();
        const animate = (now: number) => {
            const progress = Math.min((now - startedAt) / 320, 1);
            const eased = 1 - Math.pow(1 - progress, 3);
            bar.scrollLeft = start + (target - start) * eased;
            if (progress < 1) scrollFrame.current = requestAnimationFrame(animate);
            else scrollFrame.current = null;
        };
        scrollFrame.current = requestAnimationFrame(animate);
    };

    return (
        <div className="polo-header">
            <WorkspaceCommandSearch modules={modules} shortcuts={commands} searchRef={searchRef}
                onAdd={onAdd} onExecute={onExecute} onDismiss={onDismissSearch} />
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
