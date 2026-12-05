import type { ReactNode } from 'react';

interface Props {
    role?: 'listitem';
    icon?: ReactNode;
    children: ReactNode;
    action: ReactNode;
}

export default function PoloSettingsListRow({ role, icon, children, action }: Props) {
    return <div className="polo-settings-list-row" role={role}>
        {icon && <div className="polo-settings-list-icon">{icon}</div>}
        <div className="polo-settings-list-text">{children}</div>
        {action}
    </div>;
}
