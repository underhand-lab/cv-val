import { useState, useEffect, useRef, type DragEvent } from 'react';
import { usePanelGroups, PanelRow } from './usePanelGroups';

export type PanelDropZone = 'top' | 'bottom' | 'left' | 'right' | 'center';
export type PanelDropPoint = { element: Element; clientX: number; clientY: number; tabBar?: boolean };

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
    pendingInsertTargetRef
  } = usePanelGroups(items, onReorderItems, layout);

  const draggedPosRef = useRef<{ cIdx: number; rIdx: number; iIdx: number } | null>(null);
  const [dragOverPos, setDragOverPos] = useState<{ cIdx: number; rIdx: number } | null>(null);
  const [dropZone, setDropZone] = useState<PanelDropZone | null>(null);

  const pendingAddTargetRef = useRef<string | null>(null);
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

        if (pendingAddTargetRef.current && onReorderItems) {
          const targetId = pendingAddTargetRef.current;
          pendingAddTargetRef.current = null;

          const nextItems = [...items];
          const itemIdx = nextItems.findIndex(i => i.id === newItem.id);
          if (itemIdx !== -1) {
            const [removed] = nextItems.splice(itemIdx, 1);
            const newItemsOrder: T[] = [];
            let inserted = false;
            for (const existingItem of items) {
              if (existingItem.id === newItem.id) continue;
              newItemsOrder.push(existingItem);
              if (existingItem.id === targetId && !inserted) {
                newItemsOrder.push(removed);
                inserted = true;
              }
            }
            if (!inserted) newItemsOrder.push(removed);
            onReorderItems(newItemsOrder);
            return;
          }
        } else {
          groups.forEach(col => col.forEach(row => {
            if (row.tabs.includes(newItem.id)) {
              mapUpdates[row.id] = newItem.id;
              isMapChangedByInteractions = true;
            }
          }));
        }
      }
    }

    setActiveTabMap(prevMap => {
      const nextActiveTabMap = { ...prevMap, ...mapUpdates };
      let isMapChanged = isMapChangedByInteractions;

      groups.forEach((column) => {
        column.forEach((row) => {
          const key = row.id;
          const currentActiveId = nextActiveTabMap[key];
          const hasInteracted = lastInteractedItemId.current && row.tabs.includes(lastInteractedItemId.current);

          if (hasInteracted) {
            const interactedId = lastInteractedItemId.current!;
            if (currentActiveId !== interactedId) {
              nextActiveTabMap[key] = interactedId;
              isMapChanged = true;
            }
          } else if (!currentActiveId || !row.tabs.includes(currentActiveId)) {
            if (row.tabs.length > 0) {
              let nextId = row.tabs[0];
              if (currentActiveId) {
                const prevRow = prevGroupsRef.current.flatMap(c => c).find(r => r.id === row.id);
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

  const previewPanelDrop = (cIdx: number, rIdx: number, point: PanelDropPoint, zone?: 'center') => {
    const targetZone = getPanelDropZone(cIdx, rIdx, point, zone);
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
    pendingAddTargetRef,
    pendingInsertTargetRef,
    lastInteractedItemId,
    previewPanelDrop,
    onPanelDragOver: (cIdx: number, rIdx: number, event: DragEvent, zone?: 'center') =>
      previewPanelDrop(cIdx, rIdx, { element: event.currentTarget, clientX: event.clientX, clientY: event.clientY }, zone),
    onPanelDrop,
    onPanelDragLeave,
    handleDragEnd,
    setGroups
  };
}
