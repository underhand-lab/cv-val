import { vars, Button, Div, uiTokens } from '@shared/bridges/UIBridge';
import React from 'react';
import type { NavButton } from '@apps/common/navigation-types';

interface MobileNavigationProps {
    headerControl?: React.ReactNode;
    fileButtons?: NavButton[];
    toolButtons?: NavButton[];
}

const MobileNavigation: React.FC<MobileNavigationProps> = ({ fileButtons = [], toolButtons = [], headerControl }) => {

    const navStyle: React.CSSProperties & { WebkitAppRegion?: string } = {
        position: 'sticky',
        top: 0,
        width: '100%',
        maxWidth: '100vw',
        boxSizing: 'border-box',
        backgroundColor: headerControl ? vars.background : vars.secondary,
        color: headerControl ? vars.text : vars.navText,
        fontSize: uiTokens.fontSize.mobile,
        margin: 0,
        zIndex: 2000,
        transition: 'transform 0.5s ease',
        // iOS Safe Area 대응: 기기 상단 여백에 맞춰 패딩 자동 조절
        padding: '24px 4px 0',
        WebkitAppRegion: 'none',
        overflow: 'visible', // 버튼 터치 영역 확보를 위해 hidden 해제
        borderBottom: headerControl ? undefined : `1px solid ${vars.surface}`
    } as const;

    return (
        <nav className={headerControl ? "polo-mobile-navigation" : undefined} style={navStyle}>
            <div style={{
                padding: '0 15px',
                width: '100%',
                boxSizing: 'border-box',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'nowrap',
                gap: '10px',
                pointerEvents: 'auto'
            }}>
                {!headerControl && <ul style={{ display: 'flex', gap: '8px', listStyle: 'none', padding: 0, margin: 0, flexShrink: 0 }}>
                    <li style={{ margin: 0, fontWeight: 'bold' }}>
                        CV-Val
                    </li>
                </ul>}

                {headerControl ?? (<Div
                    className="hide-scrollbar"
                    style={{
                        flex: 1,
                        minWidth: 0,
                        overflowX: 'auto',
                        display: 'flex',
                        WebkitMaskImage: 'linear-gradient(to right, transparent, black 20px, black calc(100% - 20px), transparent)',
                        maskImage: 'linear-gradient(to right, transparent, black 20px, black calc(100% - 20px), transparent)',
                        padding: '4px 20px',
                        WebkitOverflowScrolling: 'touch',
                        touchAction: 'pan-x',
                        pointerEvents: 'auto'
                    }}
                >
                    <ul style={{ display: 'flex', gap: '6px', listStyle: 'none', padding: 0, margin: '0 0 0 auto', width: 'max-content', flexShrink: 0 }}>
                        {fileButtons.map((btn) => (
                            <li key={btn.name} style={{ margin: 0 }}>
                                <Button
                                    type="button"
                                    variant="navigation"
                                    onClick={btn.action}
                                    style={{ whiteSpace: 'nowrap' }}
                                >{btn.name}</Button>
                            </li>
                        ))}
                    </ul>
                </Div>)}
            </div>
        </nav>
    );
};

export default MobileNavigation;
