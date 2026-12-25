import React, { useEffect, useMemo, useState, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import type { NavButton } from '@apps/common/navigation-types';
import { Button, vars, uiTokens } from '@shared/bridges/UIBridge';


interface ElectronNavigationProps {
    headerControl?: React.ReactNode;
    fileButtons?: NavButton[];
    toolButtons?: NavButton[];
    hideFileButtons?: boolean;
}

const ElectronNavigation: React.FC<ElectronNavigationProps> = ({ fileButtons = [], toolButtons = [], headerControl, hideFileButtons = false }) => {
    const navigate = useNavigate();
    const location = useLocation();
    const [isFullScreen, setIsFullScreen] = useState(false); // 전체 화면 상태를 관리하는 새로운 state
    const [updateAvailable, setUpdateAvailable] = useState(false); // 업데이트 가능 여부 상태

    // 마우스 드래그 스크롤을 위한 Ref 및 상태
    const scrollRef = useRef<HTMLDivElement>(null);
    const isDragging = useRef(false);
    const lastX = useRef(0);
    const dragDistance = useRef(0); // 드래그인지 단순 클릭인지 구분하기 위한 누적 거리
    const [cursor, setCursor] = useState<'pointer' | 'grabbing'>('pointer');

    const buttons = useRef({ fileButtons, toolButtons });
    useEffect(() => { buttons.current = { fileButtons, toolButtons }; }, [fileButtons, toolButtons]);

    // 버튼 배열은 렌더링마다 새로 만들어지므로, 이름이 바뀔 때만 네이티브 메뉴를 다시 만듭니다.
    const menuLabels = JSON.stringify([fileButtons, toolButtons].map(list => list.map(button => button.name)));
    useEffect(() => {
        const [fileActions, toolActions] = (JSON.parse(menuLabels) as string[][])
            .map(names => names.map((label, index) => ({ label, index })));
        (window as any).electron?.ipcRenderer?.send('update-native-menu', { currentPath: location.pathname, fileActions, toolActions });
    }, [menuLabels, location.pathname]);

    useEffect(() => {
        const electron = (window as any).electron;
        if (!electron?.ipcRenderer) return;
        const handleMenuCommand = (_event: any, type: string, payload: any) => {
            if (type === 'navigate') navigate(payload);
            else if (type === 'fileAction') buttons.current.fileButtons[payload]?.action?.();
            else if (type === 'toolAction') buttons.current.toolButtons[payload]?.action?.();
        };
        electron.ipcRenderer.on('menu-command', handleMenuCommand);
        return () => { electron.ipcRenderer.removeAllListeners('menu-command'); };
    }, [navigate]);

    useEffect(() => {
        const electron = (window as any).electron;
        if (!electron?.ipcRenderer) return;
        // 메인 프로세스로부터 현재 전체 화면 상태를 요청하고, 변경 이벤트를 수신합니다.
        electron.ipcRenderer.invoke('get-fullscreen-status').then((status: boolean) => {
            setIsFullScreen(status);
        });
        electron.ipcRenderer.on('fullscreen-status-changed', (_event: any, status: boolean) => setIsFullScreen(status));
        electron.ipcRenderer.on('update-available', () => setUpdateAvailable(true));
        // 앱 시작 시 업데이트 체크 요청 (메인 프로세스에서 처리)
        electron.ipcRenderer.send('check-for-updates');

        return () => {
            electron.ipcRenderer.removeAllListeners('fullscreen-status-changed');
            electron.ipcRenderer.removeAllListeners('update-available');
        };
    }, []);

    // 마우스 드래그 핸들러
    const handleMouseDown = (e: React.MouseEvent) => {
        isDragging.current = true;
        lastX.current = e.clientX;
        dragDistance.current = 0; // 드래그 시작 시 거리 초기화
        setCursor('grabbing');
    };

    const handleTouchStart = (e: React.TouchEvent) => {
        isDragging.current = true;
        lastX.current = e.touches[0].clientX;
        dragDistance.current = 0;
        setCursor('grabbing');
    };

    const handleMouseLeaveOrUp = () => {
        isDragging.current = false;
        setCursor('pointer');
    };

    const handleMouseMove = (e: React.MouseEvent) => {
        if (!isDragging.current || !scrollRef.current) return;
        const deltaX = e.clientX - lastX.current;
        scrollRef.current.scrollLeft -= deltaX;
        lastX.current = e.clientX;
        dragDistance.current += Math.abs(deltaX); // 이동 거리 누적
    };

    const handleTouchMove = (e: React.TouchEvent) => {
        if (!isDragging.current || !scrollRef.current) return;
        const deltaX = e.touches[0].clientX - lastX.current;
        scrollRef.current.scrollLeft -= deltaX;
        lastX.current = e.touches[0].clientX;
        dragDistance.current += Math.abs(deltaX);
    };

    // 업데이트 버튼 클릭 핸들러
    const handleUpdateClick = () => {
        const electron = (window as any).electron;
        if (electron?.ipcRenderer) electron.ipcRenderer.send('start-update');
    };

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
        padding: headerControl ? 0 : '5px 0 2px',
        WebkitAppRegion: headerControl ? undefined : 'drag',
        overflow: headerControl ? 'visible' : 'hidden',
    };
    navStyle.cursor = 'default'; // 드래그 가능한 영역은 기본 커서 유지

    const interactiveStyle: React.CSSProperties & { WebkitAppRegion?: string } = { WebkitAppRegion: 'no-drag' };

    const platformPadding = useMemo(() => {
        const userAgent = window.navigator.userAgent.toLowerCase();
        const isMac = userAgent.includes('mac');
        
        return {
            // macOS: 좌측 Traffic Lights 영역 확보. 전체 화면 시 버튼이 사라지므로 패딩을 줄입니다.
            paddingLeft: isMac ? (isFullScreen ? '20px' : '80px') : '20px',
            // Windows: 우측 시스템 버튼 영역 확보
            // 전체 화면일 때는 시스템 버튼 영역이 필요 없으므로 20px로 줄입니다.
            // titleBarOverlay 설정 시 env(titlebar-area-width)로 정확한 너비를 가져올 수 있습니다.
            // 변수가 없을 경우를 대비해 기본값(fallback)을 140px에서 상황에 맞게 조정 가능합니다.
            paddingRight: isMac 
                ? '20px' 
                : (isFullScreen ? '20px' : '140px'),
        };
    }, [isFullScreen]); // isFullScreen 상태가 변경될 때마다 다시 계산

    return (
        <nav className={headerControl ? "polo-desktop-titlebar" : undefined} style={navStyle}>
            <div style={{
                ...platformPadding,
                height: headerControl ? '100%' : undefined,
                paddingTop: 0,
                paddingBottom: 0,
                width: '100%',
                boxSizing: 'border-box',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'nowrap',
                gap: headerControl ? '12px' : '50px'
            }}>

                {/* 왼쪽 로고 영역: 클릭 가능하도록 no-drag 적용 */}
                {!headerControl && <ul style={{ ...interactiveStyle, display: 'flex', gap: '8px', listStyle: 'none', padding: 0, margin: 0, flexShrink: 0, WebkitUserSelect: 'none', MozUserSelect: 'none', msUserSelect: 'none', userSelect: 'none' }}>
                    <li style={{ margin: 0 }}>CV-Val</li>
                </ul>}

                {/* 중앙 여백 영역: 아무런 스타일이 없으므로 부모의 'drag' 속성을 유지하여 창 핸들 역할을 합니다. */}
                {headerControl ?? <div style={{ flex: 1, minHeight: '30px' }} />}

                {/* 업데이트 버튼: 업데이트가 가능할 때만 표시 */}
                {updateAvailable && (
                    <Button
                        type="button"
                        noHover
                        onClick={handleUpdateClick}
                        style={{
                            ...interactiveStyle,
                            padding: `${uiTokens.space.xs}px ${uiTokens.space.lg}px`,
                            fontSize: uiTokens.fontSize.compact,
                            fontWeight: 'bold'
                        }}
                    >
                        Update Available
                    </Button>
                )}

                {!hideFileButtons && <div
                    className="hide-scrollbar"
                    ref={scrollRef}
                    onMouseDown={handleMouseDown}
                    onMouseLeave={handleMouseLeaveOrUp}
                    onMouseUp={handleMouseLeaveOrUp}
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleMouseLeaveOrUp}
                    onTouchCancel={handleMouseLeaveOrUp}
                    onMouseMove={handleMouseMove}
                    onWheel={(e) => {
                        // 세로 휠 입력을 가로 스크롤로 변환합니다.
                        if (e.deltaY !== 0) {
                            e.currentTarget.scrollLeft += e.deltaY;
                        }
                    }}
                    style={{ 
                        ...interactiveStyle,
                        pointerEvents: 'auto', // 이벤트를 확실히 수신하도록 설정
                        minWidth: 0,
                        overflowX: 'auto',
                        display: 'flex',
                        scrollbarWidth: 'none',
                        msOverflowStyle: 'none',
                        WebkitMaskImage: 'linear-gradient(to right, transparent, black 30px, black calc(100% - 30px), transparent)',
                        maskImage: 'linear-gradient(to right, transparent, black 30px, black calc(100% - 30px), transparent)',
                        padding: '0 10px', // 마진 음수 값 제거하여 드래그 영역과의 겹침 방지
                        cursor: cursor,
                        userSelect: 'none', // 드래그 중 텍스트 선택 방지
                        WebkitUserSelect: 'none',
                        WebkitOverflowScrolling: 'touch', // iOS 관성 스크롤
                        touchAction: 'pan-x' // 가로 스크롤 허용, 세로 스크롤/확대 방지
                    }}
                >
                    {/* 내부 리스트에도 명확하게 interactiveStyle 적용 */}
                    <ul style={{ ...interactiveStyle, display: 'flex', gap: '8px', listStyle: 'none', padding: 0, margin: '0 0 0 auto', width: 'max-content', flexShrink: 0 }}>
                        {fileButtons.map((btn) => (
                            <li key={btn.name} style={{ margin: 0 }}>
                                <Button
                                    type="button"
                                    variant="navigation"
                                    onClick={(event) => {
                                        // 마우스 이동 거리가 5px 미만일 때만 실제 클릭으로 인정합니다.
                                        if (event.detail === 0 || dragDistance.current < 5) {
                                            btn.action();
                                        }
                                    }}
                                    style={{ ...interactiveStyle, whiteSpace: 'nowrap' }}
                                >
                                    {btn.name}
                                </Button>
                            </li>
                        ))}
                    </ul>
                </div>}
            </div>
        </nav>
    );
};

export default ElectronNavigation;
