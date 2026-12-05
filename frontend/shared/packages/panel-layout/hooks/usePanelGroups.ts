import { useState, useEffect, useMemo, useRef } from 'react';

export interface PanelRow {
  id: string;
  tabs: string[];
}

export const generateId = () => Math.random().toString(36).substring(2, 11);

export function usePanelGroups<T extends { id: string }>(
  items: T[],
  onReorderItems?: (newItems: T[]) => void,
  layout?: any
) {
  const [groups, setGroups] = useState<PanelRow[][]>(layout?.groups || []); // [col][row] // Exported via hook return
  const [activeTabMap, setActiveTabMap] = useState<Record<string, string>>(layout?.activeTabMap || {}); // key: row.id
  const prevIdsRef = useRef<Set<string>>(new Set());
  const prevGroupsRef = useRef<PanelRow[][]>([]);

  // 외부에서 layout 주입 시 상태 동기화
  useEffect(() => {
    if (layout) {
      if (layout.groups) setGroups(layout.groups);
      if (layout.activeTabMap) setActiveTabMap(layout.activeTabMap);
    }
  }, [layout]);

  const itemsMap = useMemo(() => {
    return items.reduce((acc, m) => ({ ...acc, [m.id]: m }), {} as Record<string, T>);
  }, [items]);

  // 아이템 변경 시 그룹 동기화 (신규 아이템은 기존 그룹의 탭으로 추가)
  useEffect(() => {
    setGroups(prev => {
      const activeIds = new Set(items.map(m => m.id));
      // 1. 유효하지 않은 ID 제거 및 빈 그룹 청소
      let nextGroups = prev
        .map(col => col.map(row => ({
          ...row,
          tabs: row.tabs.filter(id => activeIds.has(id))
        })).filter(row => row.tabs.length > 0))
        .filter(col => col.length > 0);

      // 최소 1개의 패널 그룹 유지 (빈 패널이라도 헤더 부분에 + 버튼이 있도록 함)
      if (nextGroups.length === 0) {
        const firstRowId = prev[0]?.[0]?.id || generateId();
        nextGroups = [[{ id: firstRowId, tabs: [] }]];
      }

      const existingIds = new Set(nextGroups.flatMap(col => col.flatMap(row => row.tabs)));

      items.forEach(item => {
        if (!existingIds.has(item.id)) nextGroups[0][0].tabs.push(item.id);
      });
      return nextGroups;
    });
  }, [items]);

  // 활성 탭 유효성 검사
  useEffect(() => {
    const currentIds = groups.flatMap(col => col.flatMap(row => row.tabs));
    const newIds = currentIds.filter(id => !prevIdsRef.current.has(id));
    const addedId = newIds.length === 1 ? newIds[0] : undefined;
    const previousGroups = prevGroupsRef.current;
    setActiveTabMap(prev => {
      const nextMap = { ...prev };

      groups.forEach((col: PanelRow[]) => { // Explicitly type col
        col.forEach((row) => {
          const key = row.id;
          if (addedId && row.tabs.includes(addedId)) {
            nextMap[key] = addedId;
          } else if (!row.tabs.includes(nextMap[key]) && row.tabs.length > 0) {
            const prevActiveId = prev[key];
            let nextId = row.tabs[0];
            
            if (prevActiveId) {
              const prevRow = previousGroups.flat().find(r => r.id === row.id);
              if (prevRow) {
                const prevIdx = prevRow.tabs.indexOf(prevActiveId);
                if (prevIdx !== -1) {
                  nextId = row.tabs[Math.min(prevIdx, row.tabs.length - 1)];
                }
              }
            }
            nextMap[key] = nextId;
          } else if (row.tabs.length === 0 && nextMap[key]) {
            delete nextMap[key];
          }
        });
      });
      return nextMap;
    });
    prevIdsRef.current = new Set(currentIds);
    prevGroupsRef.current = groups;
  }, [groups]);

  const handleDropLogic = ( // Explicitly type parameters for clarity
    draggedPos: { cIdx: number; rIdx: number; iIdx: number },
    target: { cIdx: number; rIdx: number },
    dropZone: 'top' | 'bottom' | 'left' | 'right' | 'center',
    insertionIndex?: number,
  ) => {
    const next = groups.map(col => col.map(row => ({ ...row, tabs: [...row.tabs] })));
    const movedId = next[draggedPos.cIdx][draggedPos.rIdx].tabs[draggedPos.iIdx];

    next[draggedPos.cIdx][draggedPos.rIdx].tabs.splice(draggedPos.iIdx, 1);

    if (dropZone === 'center') {
      const targetTabs = next[target.cIdx][target.rIdx].tabs;
      targetTabs.splice(insertionIndex ?? targetTabs.length, 0, movedId);
    } else if (dropZone === 'left' || dropZone === 'right') {
      const ins = dropZone === 'right' ? target.cIdx + 1 : target.cIdx;
      next.splice(ins, 0, [{ id: generateId(), tabs: [movedId] }]);
    } else {
      const ins = dropZone === 'bottom' ? target.rIdx + 1 : target.rIdx;
      next[target.cIdx].splice(ins, 0, { id: generateId(), tabs: [movedId] });
    }

    const cleaned = next.map(col => col.filter(r => r.tabs.length > 0)).filter(c => c.length > 0);
    setGroups(cleaned);
    onReorderItems?.(cleaned.flatMap(col => col.flatMap(row => row.tabs)).map(id => itemsMap[id]));
  };

  return {
    groups,
    itemsMap,
    activeTabMap,
    setActiveTabMap,
    handleDropLogic,
    setGroups,
  };
}