import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

interface Props {
    title: string;
    actions: ReactNode;
    status?: ReactNode;
    installed: ReactNode;
    catalog: ReactNode;
}

export default function PoloManagementTabs({ title, actions, status, installed, catalog }: Props) {
    const { t } = useTranslation();
    const id = useId();
    const [active, setActive] = useState(0);
    const labels = [t('models.isInstalled'), t('models.catalog')];
    return <section className="polo-management" aria-labelledby={`${id}-title`}>
        <div className="polo-management-heading">
            <h3 id={`${id}-title`}>{title}</h3>
            <div className="polo-install-actions">{actions}</div>
        </div>
        {status}
        <div className="polo-favorite-tabs" role="tablist" aria-labelledby={`${id}-title`} onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - active;
            setActive(next);
            document.getElementById(`${id}-tab-${next}`)?.focus();
        }}>
            {labels.map((name, index) => <button key={index} type="button" role="tab" id={`${id}-tab-${index}`}
                aria-selected={active === index} tabIndex={active === index ? 0 : -1} aria-controls={`${id}-panel-${index}`}
                onClick={() => setActive(index)}>{name}</button>)}
        </div>
        {[installed, catalog].map((content, index) => <div key={index} id={`${id}-panel-${index}`}
            className="polo-settings-list" role="tabpanel" aria-labelledby={`${id}-tab-${index}`}
            tabIndex={0} hidden={active !== index}>{content}</div>)}
    </section>;
}
