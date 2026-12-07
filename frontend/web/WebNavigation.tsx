import { Button, vars, uiTokens } from '@shared/bridges/UIBridge';
import React from 'react';
import type { NavButton } from '@apps/common/navigation-types';

interface WebNavigationProps {
    headerControl?: React.ReactNode;
    fileButtons?: NavButton[];
    toolButtons?: any[];
}

const WebNavigation: React.FC<WebNavigationProps> = ({ fileButtons = [], toolButtons = [], headerControl }) => {

    const navStyle: React.CSSProperties & { WebkitAppRegion?: string } = {
        position: 'sticky',
        top: 0,
        width: '100%',
        maxWidth: '100vw',
        boxSizing: 'border-box',
        backgroundColor: headerControl ? vars.background : vars.secondary,
        color: headerControl ? vars.text : vars.navText,
        fontSize: uiTokens.fontSize.body,
        margin: 0,
        zIndex: 2000,
        transition: 'transform 0.5s ease',
        padding: '10px 0',
        WebkitAppRegion: 'none',
        overflow: headerControl ? 'visible' : 'hidden',
        borderBottom: 'none',
    };

    return (
        <nav className={headerControl ? "polo-web-navigation" : undefined} style={navStyle}>
            <div style={{
                padding: '0 20px',
                width: '100%',
                boxSizing: 'border-box',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'nowrap',
                gap: headerControl ? '12px' : '50px'
            }}>
                {!headerControl && <ul style={{ display: 'flex', gap: '8px', listStyle: 'none', padding: 0, margin: 0, flexShrink: 0 }}>
                    <li style={{ margin: 0 }}>
                        CV-Val
                    </li>
                </ul>}

                {headerControl ?? (<div
                    className="hide-scrollbar"
                    style={{
                        flex: 1,
                        minWidth: 0,
                        overflowX: 'auto',
                        display: 'flex',
                        scrollbarWidth: 'none',
                        msOverflowStyle: 'none',
                        WebkitMaskImage: 'linear-gradient(to right, transparent, black 30px, black calc(100% - 30px), transparent)',
                        maskImage: 'linear-gradient(to right, transparent, black 30px, black calc(100% - 30px), transparent)',
                        margin: '0 -30px',
                        padding: '0 30px',
                        WebkitOverflowScrolling: 'touch',
                        touchAction: 'pan-x'
                    }}
                >
                    <ul style={{ display: 'flex', gap: '8px', listStyle: 'none', padding: 0, margin: '0 0 0 auto', width: 'max-content', flexShrink: 0 }}>
                        {fileButtons.map((btn) => (
                            <li key={btn.name} style={{ margin: 0 }}>
                                <Button
                                    type="button"
                                    variant="navigation"
                                    onClick={btn.action}
                                    style={{ whiteSpace: 'nowrap' }}
                                >
                                    {btn.name}
                                </Button>
                            </li>
                        ))}
                    </ul>
                </div>)}
            </div>
        </nav>
    );
};

export default WebNavigation;
