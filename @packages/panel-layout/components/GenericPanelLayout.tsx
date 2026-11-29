import React, { forwardRef, useMemo, useSyncExternalStore } from 'react';
import { Panel, Group, Layout } from 'react-resizable-panels';
import { Div, vars } from "@shared/bridges/UIBridge";
import { 
  useGenericPanelLayout, 
  GenericPanelLayoutHandle, 
  LayoutItem,
  PanelLayout,
  SerializedPanelLayout 
} from '../hooks/useGenericPanelLayout';
import { usePanelTabPointerDrag } from '../hooks/usePanelTabPointerDrag';
import { ResizeHandle, panelGap } from './ResizeHandle';
import { GenericPanelRowContent } from './GenericPanelRowContent';
export type { 
  GenericPanelLayoutHandle, 
  LayoutItem, 
  PanelLayout, 
  SerializedPanelLayout 
};

export interface GenericPanelLayoutProps<T> {
  items: T[];
  renderItem: (
    item: T,
    id: string, // 내부에서 발급한 ID를 외부로 전달
    handlers: { onDragStart: () => void; onDragEnd: () => void }
  ) => React.ReactNode;
  renderTabLabel?: (item: T, isActive: boolean, id: string) => React.ReactNode;
  onItemInit?: (item: T, id: string) => void;
  onItemCleanup?: (item: T, id: string) => void;
  getItemDeps?: (item: T, id: string) => any[];
  onRemoveItem?: (item: T, id: string) => void;
  onReorderItems?: (newItems: T[]) => void;
  onAddItem?: () => Promise<T | undefined>;
  emptyPlaceholder?: React.ReactNode;
  labels?: {
    toVertical: string;
    toHorizontal: string;
  };
  maxColumns?: number;
  maxRows?: number;
  layout?: SerializedPanelLayout;
  onLayoutChange?: (layoutJson: PanelLayout<T>) => void;
  onLayoutChangeEnd?: (layoutJson: PanelLayout<T>) => void;
}

function subscribeToPopups(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}

const hasOpenPopup = () => document.querySelector('[data-workspace-popup]') !== null;
const noOpenPopup = () => false;

/**
 * GenericPanelLayout은 도메인 데이터 T를 내부 관리용 ID와 함께 래핑하여 레이아웃을 구성합니다.
 */
function GenericPanelLayoutComponent<T>(
  props: GenericPanelLayoutProps<T>, 
  ref: React.ForwardedRef<GenericPanelLayoutHandle<T>>
) {
  const layoutResult = useGenericPanelLayout(props, ref);
  const tabPointerHandlers = usePanelTabPointerDrag(layoutResult);
  const popupOpen = useSyncExternalStore(subscribeToPopups, hasOpenPopup, noOpenPopup);

  const {
    groups,
    colSizes,
    setColSizes,
    rowSizesMap,
    handleResizeEnd,
    setRowSizesMap,
  } = layoutResult;

  // 그룹에 초기 비율을 전달해 드래그 중 개별 패널이 다시 등록되는 것을 방지한다.
  const memoizedColDefaults = useMemo(() => {
    const defaults: Layout = {};
    groups.forEach((_, i) => {
      const id = `col-${i}`;
      defaults[id] = colSizes[id] ?? (100 / groups.length);
    });
    return defaults;
  }, [groups, colSizes]);

  const memoizedRowDefaults = useMemo(() => groups.map((column, cIdx) => {
    const defaults: Layout = {};
    column.forEach(row => {
      defaults[row.id] = rowSizesMap[cIdx]?.[row.id] ?? (100 / column.length);
    });
    return defaults;
  }), [groups, rowSizesMap]);

  return (
    <Div className="generic-panel-container" {...tabPointerHandlers} style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden', position: 'relative', backgroundColor: vars.background, boxSizing: 'border-box', paddingInline: panelGap, paddingBottom: panelGap }}>
      <Group 
        orientation="horizontal" 
        disabled={popupOpen}
        snapBehavior="on-release"
        defaultLayout={memoizedColDefaults}
        key={`h-group-${groups.length}`}
        className="panel-column-group"
        style={{ flex: 1, position: "relative" }}
        onLayoutChange={setColSizes}
        onLayoutChanged={() => handleResizeEnd()}
      >
        {groups.flatMap((column, cIdx) => {
          const colElements: React.ReactNode[] = [
            <Panel 
              key={`col-${cIdx}`} 
              id={`col-${cIdx}`} 
              minSize={20}
            >
              <Group 
                key={`v-group-${cIdx}-${column.length}`}
                orientation="vertical" 
                defaultLayout={memoizedRowDefaults[cIdx]}
                onLayoutChange={(sizes: Layout) => setRowSizesMap(prev => ({ ...prev, [cIdx]: sizes }))}
                onLayoutChanged={() => handleResizeEnd()}
              >
                {column.flatMap((row, rIdx) => {
                  const rowElements: React.ReactNode[] = [
                    <Panel 
                      key={row.id} 
                      id={row.id} 
                      minSize={15}
                    >
                      <GenericPanelRowContent
                        cIdx={cIdx}
                        rIdx={rIdx}
                        row={row}
                        layout={layoutResult}
                        externalProps={props}
                      />
                    </Panel>
                  ];
                  if (rIdx < column.length - 1) {
                    rowElements.push(
                      <ResizeHandle 
                        key={`sep-row-${row.id}`} 
                        direction="horizontal" 
                      />
                    );
                  }
                  return rowElements;
                })}
              </Group> 
            </Panel>
          ];
          if (cIdx < groups.length - 1) {
            colElements.push(
              <ResizeHandle 
                key={`sep-col-${cIdx}`} 
                direction="vertical" 
              />
            );
          }
          return colElements;
        })}
      </Group>
    </Div>
  );
}

export const GenericPanelLayout = forwardRef(GenericPanelLayoutComponent) as <T>(
  props: GenericPanelLayoutProps<T> & { ref?: React.Ref<GenericPanelLayoutHandle<T>> }
) => React.ReactElement;
