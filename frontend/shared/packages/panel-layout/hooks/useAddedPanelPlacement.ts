import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type { LayoutItem } from './useGenericPanelLayout';
import type { PanelRow } from './usePanelGroups';

interface Target<T> {
  item: T;
  rowId: string;
  afterId?: string;
}

export function useAddedPanelPlacement<T>(
  items: LayoutItem<T>[],
  groups: PanelRow[][],
  setGroups: Dispatch<SetStateAction<PanelRow[][]>>,
  selectTabs: Dispatch<SetStateAction<Record<string, string>>>,
  reorder: (items: LayoutItem<T>[]) => void,
) {
  const [targets, setTargets] = useState<Target<T>[]>([]);

  useEffect(() => {
    const target = targets[0];
    if (!target) return;
    const added = items.find(entry => entry.data === target.item);
    const rows = groups.flat();
    const destination = rows.find(row => row.id === target.rowId);
    // The caller updates items through its own state; wait for the group sync to place the new tab.
    if (added && !rows.some(row => row.tabs.includes(added.id))) return;
    setTargets(current => current.slice(1));
    if (!added || !destination) return;

    const next = groups.map(column => column.map(row => {
      const tabs = row.tabs.filter(id => id !== added.id);
      if (row.id === destination.id) {
        const anchor = target.afterId ? tabs.indexOf(target.afterId) : -1;
        tabs.splice(anchor < 0 ? tabs.length : anchor + 1, 0, added.id);
      }
      return { ...row, tabs };
    }).filter(row => row.tabs.length)).filter(column => column.length);

    setGroups(next);
    selectTabs(previous => ({ ...previous, [destination.id]: added.id }));

    const reordered = items.filter(entry => entry !== added);
    const anchor = reordered.findIndex(entry => entry.id === target.afterId);
    if (anchor >= 0 && items[anchor + 1] !== added) {
      reordered.splice(anchor + 1, 0, added);
      reorder(reordered);
    }
  }, [targets, items, groups, setGroups, selectTabs, reorder]);

  return (item: T, rowId: string, afterId?: string) => {
    setTargets(current => [...current, { item, rowId, afterId }]);
  };
}
