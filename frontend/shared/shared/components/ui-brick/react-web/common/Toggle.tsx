import React, { useId, useState } from 'react';
import Div from './Div';
import { uiTokens } from '../../variables';

interface ToggleProps {
    title: string;
    children: React.ReactNode;
}

export const Toggle: React.FC<ToggleProps> = ({ title, children }) => {
    const [isOpen, setIsOpen] = useState(false);
    const contentId = useId();

    return (
        <Div style={{ marginBottom: uiTokens.space.md, width: '100%', boxSizing: 'border-box', minWidth: 0 }}>
            <button
                type="button"
                className="ui-brick-toggle-trigger"
                aria-expanded={isOpen}
                aria-controls={contentId}
                onClick={() => setIsOpen(open => !open)}
                style={{
                    width: '100%',
                    background: 'transparent',
                    color: 'inherit',
                    font: 'inherit',
                    border: 0,
                    padding: 0,
                    margin: 0,
                    cursor: 'pointer',
                    fontWeight: 'bold',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    userSelect: 'none',
                    gap: uiTokens.space.md,
                }}
            >
                <span style={{ textAlign: 'left' }}>{title}</span>
                <span aria-hidden="true" style={{ fontSize: '10px' }}>{isOpen ? '▲' : '▼'}</span>
            </button>

            <Div id={contentId} inert={!isOpen} style={{
                display: 'grid',
                gridTemplateRows: isOpen ? '1fr' : '0fr',
                transition: 'grid-template-rows 0.3s ease-out, opacity 0.3s ease-out',
                opacity: isOpen ? 1 : 0,
                pointerEvents: isOpen ? 'auto' : 'none',
            }}
            >
                <Div style={{ overflow: 'hidden', minHeight: '0px' }}>
                    <Div style={{
                        padding: `${uiTokens.space.md}px 0`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '12px',
                    }}>
                        {children}
                    </Div>
                </Div>
            </Div>
        </Div>
    );
};

export default Toggle;
