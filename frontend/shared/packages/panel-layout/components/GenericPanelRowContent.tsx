import React from 'react';
import { panelColors as vars } from '../theme';
import { PanelGroup } from './PanelGroup';
import { PanelItemLifecycleWrapper } from './PanelItemLifecycleWrapper';
import { GenericPanelLayoutProps } from './GenericPanelLayout';
import { useGenericPanelLayout } from '../hooks/useGenericPanelLayout';

interface GenericPanelRowContentProps<T> {
  cIdx: number;
  rIdx: number;
  row: { id: string; tabs: string[] };
  layout: ReturnType<typeof useGenericPanelLayout<T>>;
  externalProps: GenericPanelLayoutProps<T>;
}

/** 
 * 개별 패널(로우)의 내부 콘텐츠(탭 그룹 및 라이프사이클)를 담당하는 컴포넌트 
 */
export function GenericPanelRowContent<T>({
  cIdx,
  rIdx,
  row,
  layout,
  externalProps,
}: GenericPanelRowContentProps<T>) {
  const { 
    itemsMap, activeTabMap, setActiveTabMap, handleRemoveItem, 
    placeAddedItem, rememberPanel, dragOverPos, dropZone, tabInsertion,
    onPanelDragOver, onPanelDrop, onPanelDragLeave, setDraggedPos, handleDragEnd 
  } = layout;

  const { 
    renderTabLabel, onAddItem, onItemInit, onItemCleanup, getItemDeps, renderItem 
  } = externalProps;

  return (
    <PanelGroup
      labels={{ close: externalProps.controlLabels?.close ?? 'Close', add: externalProps.controlLabels?.add ?? 'Add tool' }}
      cIdx={cIdx} rIdx={rIdx} group={row.tabs} itemsMap={itemsMap}
      activeTabId={activeTabMap[row.id]}
      addButtonStyle={externalProps.addButtonStyle}
      fadeOverflowTabs={externalProps.fadeOverflowTabs}
      onInteract={() => rememberPanel(row.id)}
      scrollable={!!itemsMap[activeTabMap[row.id]] && externalProps.scrollableItem?.(itemsMap[activeTabMap[row.id]].data)}
      onSelectTab={(id) => setActiveTabMap(prev => ({ ...prev, [row.id]: id }))}
      onRemoveItem={(id) => handleRemoveItem(id, row.id, row.tabs)}
      renderTabLabel={(wrapped, isActive) => {
        if (renderTabLabel) return renderTabLabel(wrapped.data, isActive, wrapped.id);
        const data = wrapped.data as any;
        return (
          <span style={{ fontSize: '12px', color: vars.text, fontWeight: 'bold' }}>
            {data.title ?? data.name ?? wrapped.id}
          </span>
        );
      }}
      onAddItem={onAddItem ? async () => {
        const afterId = activeTabMap[row.id];
        const added = await onAddItem();
        if (added !== undefined) placeAddedItem(added, row.id, afterId);
      } : undefined}
      renderItem={(wrapped, handlers) => (
        <PanelItemLifecycleWrapper
          item={wrapped.data}
          id={wrapped.id}
          onInit={onItemInit}
          onCleanup={onItemCleanup}
          deps={getItemDeps?.(wrapped.data, wrapped.id)}
        >
          {renderItem(wrapped.data, wrapped.id, handlers)}
        </PanelItemLifecycleWrapper>
      )}
      dragOverPos={dragOverPos}
      dropZone={dropZone}
      insertionSlot={tabInsertion?.cIdx === cIdx && tabInsertion.rIdx === rIdx ? tabInsertion.slot : undefined}
      onPanelDragOver={onPanelDragOver}
      onPanelDrop={onPanelDrop}
      onPanelDragLeave={onPanelDragLeave}
      onTabDragStart={(iIdx, e) => {
        // 폴리필 및 일부 브라우저에서 드래그 세션을 활성화하기 위해 데이터 설정 필요
        e.dataTransfer.setData('text/plain', ''); 
        setDraggedPos({ cIdx, rIdx, iIdx });
      }}
      onDragEnd={handleDragEnd}
    />
  );
}
