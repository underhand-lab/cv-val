import type { CSSProperties } from 'react';
import settingsIcon from '@shared/assets/icons/settings.svg';
import slidersIcon from '@shared/assets/icons/sliders.svg';
import '@shared/assets/icons/icon-mask.css';

const paths = {
    models: 'M12 3 3 8l9 5 9-5-9-5ZM3 12l9 5 9-5M3 16l9 5 9-5',
    plugins: 'M12 22v-2m-3 0h6m-3 0v-5m-5-5v2a5 5 0 0 0 10 0v-2M6 10h12M9 10V4m6 6V4',
    analysis: 'M3 19V5m0 14h18M6 15l4-5 4 3 6-7m-4 0h4v4',
    load: 'M3 18V6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v1M3 18l3-7h15l-3 7H3Z',
    save: 'M4 4h13l3 3v13H4V4Zm4 0v5h8V4M8 20v-7h8v7',
    savePipeline: 'M5 13v6h14v-6M12 4v10m-4-4 4 4 4-4',
    module: 'M4 4h16v16H4V4Zm0 5h16M9 9v11',
    overlays: 'M3 5h18v14H3V5Zm4 10 4-6 3 4 3-3',
    table: 'M4 5h16v14H4V5Zm0 5h16M4 15h16M10 10v9',
    ball: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM6 7a8 8 0 0 1 0 10m12-10a8 8 0 0 0 0 10',
    bat: 'm5 19 2 2 12-12a3 3 0 0 0-4-4L5 19Zm3-4 2 2',
    previous: 'M7 6v12m11-12-8 6 8 6V6Z',
    play: 'm8 5 12 7-12 7V5Z',
    pause: 'M9 5v14m6-14v14',
    next: 'M17 6v12M6 6l8 6-8 6V6Z',
};

export type PoloIconName = 'settings' | 'appearance' | keyof typeof paths;

export default function PoloIcon({ name }: { name: PoloIconName }) {
    if (name === 'settings' || name === 'appearance') {
        const icon = name === 'appearance' ? slidersIcon : settingsIcon;
        return <span aria-hidden="true" className="asset-icon polo-action-icon" style={{ '--icon-mask': `url("${icon}")` } as CSSProperties} />;
    }
    return <svg aria-hidden="true" className="polo-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={paths[name]} />
    </svg>;
}
