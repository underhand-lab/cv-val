import { useState, useEffect, useRef, type DragEvent } from 'react';
import { usePanelGroups, PanelRow } from './usePanelGroups';

export type PanelDropZone = 'top' | 'bottom' | 'left' | 'right' | 'center';
export type PanelDropPoint = { element: Element; clientX: number; clientY: number; tabBar?: Element };

export function nativePanelDropPoint(event: DragEvent, zone?: 'center'): PanelDropPoint {
  const { currentTarget, clientX, clientY } = event;
  return { element: currentTarget, clientX, clientY, tabBar: zone ? currentTarget : undefined };
}

export function usePanelLayoutState<T extends { id: string }>(
  items: T[],
  onReorderItems?: (newItems: T[]) => void,
  maxColumns?: number,
  maxRows?: number,
  layout?: any
) {
  const {
    groups,
    itemsMap,
    activeTabMap,
    setActiveTabMap,
    handleDropLogic,
    setGroups,
  } = usePanelGroups(items, onReorderItems, layout);

  const draggedPosRef = useRef<{ cIdx: number; rIdx: number; iIdx: number } | null>(null);
  const [dragOverPos, setDragOverPos] = useState<{ cIdx: number; rIdx: number } | null>(null);
  const [tabInsertion, setTabInsertion] = useState<{ cIdx: number; rIdx: number; slot: number } | null>(null);
  const [dropZone, setDropZone] = useState<PanelDropZone | null>(null);

  const lastInteractedItemId = useRef<string | null>(null);
  const prevItemsLengthRef = useRef(items.length);
  const prevGroupsRef = useRef<PanelRow[][]>(groups);

  useEffect(() => {
    let isMapChangedByInteractions = false;
    let mapUpdates: Record<string, string> = {};

    // Detect new item additions for focusing and reordering
    if (items.length > prevItemsLengthRef.current) {
      const prevTabs = prevGroupsRef.current.flatMap(c => c).flatMap(r => r.tabs);
      const newItems = items.filter(it => !prevTabs.includes(it.id));

      if (newItems.length === 1) {
        const newItem = newItems[0];
        lastInteractedItemId.current = newItem.id;

        groups.forEach(col => col.forEach(row => {
          if (row.tabs.includes(newItem.id)) {
            mapUpdates[row.id] = newItem.id;
            isMapChangedByInteractions = true;
          }
        }));
      }
    }

    const interactedId = lastInteractedItemId.current;
    const previousGroups = prevGroupsRef.current;
    setActiveTabMap(prevMap => {
      const nextActiveTabMap = { ...prevMap, ...mapUpdates };
      let isMapChanged = isMapChangedByInteractions;

      groups.forEach((column) => {
        column.forEach((row) => {
          const key = row.id;
          const currentActiveId = nextActiveTabMap[key];
          if (interactedId && row.tabs.includes(interactedId)) {
            if (currentActiveId !== interactedId) {
              nextActiveTabMap[key] = interactedId;
              isMapChanged = true;
            }
          } else if (!currentActiveId || !row.tabs.includes(currentActiveId)) {
            if (row.tabs.length > 0) {
              let nextId = row.tabs[0];
              if (currentActiveId) {
                const prevRow = previousGroups.flat().find(r => r.id === row.id);
                if (prevRow) {
                  const prevIndex = prevRow.tabs.indexOf(currentActiveId);
                  const targetIndex = Math.min(prevIndex, row.tabs.length - 1);
                  nextId = row.tabs[Math.max(0, targetIndex)];
                }
              }
              nextActiveTabMap[key] = nextId;
              isMapChanged = true;
            }
          }
        });
      });

      return isMapChanged ? nextActiveTabMap : prevMap;
    });

    lastInteractedItemId.current = null;
    prevItemsLengthRef.current = items.length;
    prevGroupsRef.current = groups;
  }, [groups, items, setActiveTabMap, onReorderItems]);

  const getPanelDropZone = (cIdx: number, rIdx: number, point: PanelDropPoint, zone?: 'center') => {
    const draggedPos = draggedPosRef.current;
    if (!draggedPos || (draggedPos.cIdx === cIdx && draggedPos.rIdx === rIdx && groups[cIdx][rIdx].tabs.length === 1)) return null;
    if (zone === 'center') return zone;

    const rect = point.element.getBoundingClientRect();
    const x = point.clientX - rect.left;
    const y = point.clientY - rect.top;
    const edge = 0.2;
    let targetZone: PanelDropZone = 'center';

    if (x < rect.width * edge) targetZone = 'left';
    else if (x > rect.width * (1 - edge)) targetZone = 'right';
    else if (!point.tabBar && y < rect.height * edge) targetZone = 'top';
    else if (!point.tabBar && y > rect.height * (1 - edge)) targetZone = 'bottom';

    if (maxColumns && (targetZone === 'left' || targetZone === 'right') && groups.length >= maxColumns) {
      targetZone = 'center';
    }
    if (maxRows && (targetZone === 'top' || targetZone === 'bottom') && groups[cIdx].length >= maxRows) {
      targetZone = 'center';
    }

    return targetZone;
  };

  const getTabReorder = (cIdx: number, rIdx: number, point: PanelDropPoint) => {
    const source = draggedPosRef.current;
    if (!point.tabBar || source?.cIdx !== cIdx || source.rIdx !== rIdx) return null;
    const tabs = groups[cIdx]?.[rIdx]?.tabs;
    if (!tabs?.[source.iIdx]) return null;

    const nextTab = Array.from(point.tabBar.querySelectorAll<HTMLElement>('[data-panel-tab-list] > [data-panel-tab]'))
      .find(tab => {
        const { left, width } = tab.getBoundingClientRect();
        return point.clientX < left + width / 2;
      });
    const slot = nextTab ? Number(nextTab.dataset.panelTab) : tabs.length;
    const index = slot > source.iIdx ? slot - 1 : slot;
    return { source, slot, index };
  };

  const commitTabReorder = (cIdx: number, rIdx: number, point: PanelDropPoint) => {
    const reorder = getTabReorder(cIdx, rIdx, point);
    if (!reorder) return false;
    if (reorder.index !== reorder.source.iIdx) {
      handleDropLogic(reorder.source, { cIdx, rIdx }, 'center', reorder.index);
    }
    handleDragEnd();
    return true;
  };

  const previewPanelDrop = (cIdx: number, rIdx: number, point: PanelDropPoint, zone?: 'center') => {
    const reorder = getTabReorder(cIdx, rIdx, point);
    setTabInsertion(reorder && reorder.index !== reorder.source.iIdx ? { cIdx, rIdx, slot: reorder.slot } : null);
    const targetZone = reorder ? null : getPanelDropZone(cIdx, rIdx, point, zone);
    setDragOverPos(targetZone ? { cIdx, rIdx } : null);
    setDropZone(targetZone);
  };

  const onPanelDrop = (cIdx: number, rIdx: number, targetZone: PanelDropZone) => {
    const draggedPos = draggedPosRef.current;
    if (!draggedPos) return;

    const draggedId = groups[draggedPos.cIdx][draggedPos.rIdx].tabs[draggedPos.iIdx];
    const targetRowId = groups[cIdx][rIdx].id;
    lastInteractedItemId.current = draggedId;
    handleDropLogic(draggedPos, { cIdx, rIdx }, targetZone);
    if (targetZone === 'center') {
      setActiveTabMap(prev => ({ ...prev, [targetRowId]: draggedId }));
    }
    handleDragEnd();
  };

  const onPanelDragLeave = () => {
    setDragOverPos(null);
    setDropZone(null);
    setTabInsertion(null);
  };

  const handleDragEnd = () => {
    draggedPosRef.current = null;
    onPanelDragLeave();
  };

  return {
    groups,
    itemsMap,
    activeTabMap,
    setActiveTabMap,
    setDraggedPos: (position: NonNullable<typeof draggedPosRef.current>) => { draggedPosRef.current = position; },
    getPanelDropZone,
    dragOverPos,
    dropZone,
    tabInsertion,
    commitTabReorder,
    lastInteractedItemId,
    previewPanelDrop,
    onPanelDragOver: (cIdx: number, rIdx: number, event: DragEvent, zone?: 'center') =>
      previewPanelDrop(cIdx, rIdx, nativePanelDropPoint(event, zone), zone),
    onPanelDrop,
    onPanelDragLeave,
    handleDragEnd,
    setGroups
  };
}
