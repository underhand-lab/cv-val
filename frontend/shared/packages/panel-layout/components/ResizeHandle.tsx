import React from 'react';
import { Separator } from 'react-resizable-panels';
import { panelTokens as uiTokens } from '../theme';

const Div = 'div';

import './ResizeHandle.css';

export const panelGap = uiTokens.space.xs;

interface ResizeHandleProps {
  direction: 'horizontal' | 'vertical';
}

export const ResizeHandle: React.FC<ResizeHandleProps> = ({ direction }) => {
  const isHorizontal = direction === 'horizontal';

  return (
    <Separator
      className="panel-resize-handle"
      style={{
        height: isHorizontal ? '12px' : undefined, // 터치 영역 확장
        width: isHorizontal ? '100%' : '12px',
        margin: isHorizontal ? '-4px 0' : '0 -4px', // 12px 터치 영역, 4px 분할 간격
        backgroundColor: 'transparent',
        cursor: isHorizontal ? 'row-resize' : 'col-resize',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000, // 탭 바(100)보다 확실히 높게 설정하여 터치/클릭 차단 방지
        outline: 'none',
        touchAction: 'none', // 리사이즈 중 브라우저 스크롤 방지
        pointerEvents: 'auto' // 이벤트를 확실히 수신
      }}
    >
      <Div className="panel-resize-handle-line" style={{
        height: isHorizontal ? panelGap : undefined,
        width: isHorizontal ? '100%' : panelGap,
        alignSelf: isHorizontal ? undefined : 'stretch',
        marginTop: isHorizontal ? undefined : uiTokens.radius.sm,
        borderRadius: uiTokens.radius.md,
        pointerEvents: 'none',
      }} />
    </Separator>
  );
};
