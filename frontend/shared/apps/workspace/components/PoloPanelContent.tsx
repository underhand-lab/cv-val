import { useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { AnalysisModule } from '@modules/types/analysis-module';
import PoloCommandHelp from './PoloCommandHelp';

export const poloPanelTypes = {
    analysis: 'polo-analysis',
    settings: 'polo-settings',
    commandHelp: 'polo-command-help',
} as const;

function panel(type: string, title: string): AnalysisModule {
    return { type, title, View: () => null, Settings: () => null, defaultSettings: null };
}

export type PoloPanelType = (typeof poloPanelTypes)[keyof typeof poloPanelTypes];

export const poloPanelRegistry = {
    [poloPanelTypes.analysis]: panel(poloPanelTypes.analysis, 'navigation.newAnalysis'),
    [poloPanelTypes.settings]: panel(poloPanelTypes.settings, 'settings.title'),
    [poloPanelTypes.commandHelp]: {
        ...panel(poloPanelTypes.commandHelp, 'commands.helpTitle'),
        View: PoloCommandHelp,
    },
};

export function usePoloPanelContent() {
    const [containers] = useState(() => {
        return Object.fromEntries(Object.values(poloPanelTypes).map(type => {
            const element = document.createElement('div');
            element.className = 'polo-panel-content';
            return [type, element];
        }));
    });

    return {
        // The portal's container stays mounted so a tab change preserves asynchronous work.
        portal: (type: string, content: ReactNode) => createPortal(content, containers[type], type),
        slot: (type: string) => <PanelSlot container={containers[type]} />,
    };
}

function PanelSlot({ container }: { container: HTMLElement }) {
    const [host, setHost] = useState<HTMLDivElement | null>(null);

    useLayoutEffect(() => {
        if (!host) return;
        host.appendChild(container);
        return () => { if (container.parentNode === host) container.remove(); };
    }, [container, host]);

    return <div ref={setHost} style={{ height: '100%' }} />;
}
