import { useRef, type PointerEvent } from 'react';
import type { PanelDropPoint } from './usePanelLayoutState';

interface TabPointerDragOptions {
  setDraggedPos: (position: { cIdx: number; rIdx: number; iIdx: number }) => void;
  previewPanelDrop: (cIdx: number, rIdx: number, point: PanelDropPoint, zone?: 'center') => void;
  commitPanelDrop: (cIdx: number, rIdx: number, point: PanelDropPoint, zone?: 'center') => void;
  onPanelDragLeave: () => void;
  handleDragEnd: () => void;
}

const panelSelector = '[data-panel-column][data-panel-row]';
const tabSelector = '[data-panel-tab]';
const controlSelector = 'button, a, input, select, textarea, [role="button"]';
const dragThreshold = 8;

export function usePanelTabPointerDrag(options: TabPointerDragOptions) {
  const pointer = useRef<{ id: number; x: number; y: number; dragging: boolean } | null>(null);
  const suppressClick = useRef(false);

  const targetAt = (event: PointerEvent) => {
    const { clientX, clientY, currentTarget } = event;
    const hit = currentTarget.ownerDocument.elementFromPoint(clientX, clientY);
    const panel = hit?.closest<HTMLElement>(panelSelector);
    if (!panel || !hit || panel.closest('.generic-panel-container') !== currentTarget) return null;

    const tabBar = hit.closest('[data-panel-tab-bar]') ?? undefined;
    const point: PanelDropPoint = { element: panel, clientX, clientY, tabBar };
    const zone = point.tabBar && hit.closest(`${tabSelector}, ${controlSelector}`) ? 'center' : undefined;
    return { cIdx: Number(panel.dataset.panelColumn), rIdx: Number(panel.dataset.panelRow), point, zone } as const;
  };

  const crossedThreshold = (event: PointerEvent, start: NonNullable<typeof pointer.current>) =>
    Math.hypot(event.clientX - start.x, event.clientY - start.y) >= dragThreshold;

  const cancel = (event: PointerEvent) => {
    if (event.pointerId !== pointer.current?.id) return;
    pointer.current = null;
    options.handleDragEnd();
  };

  return {
    onPointerDownCapture(event: PointerEvent<HTMLDivElement>) {
      if (event.pointerType !== 'mouse' || event.button !== 0 || !event.isPrimary) return;
      suppressClick.current = false;
      if (!(event.target instanceof Element) || event.target.closest(controlSelector)) return;
      const tab = event.target.closest<HTMLElement>(tabSelector);
      const panel = tab?.closest<HTMLElement>(panelSelector);
      if (!tab || !panel || panel.closest('.generic-panel-container') !== event.currentTarget) return;

      tab.setPointerCapture(event.pointerId);
      pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
      options.setDraggedPos({
        cIdx: Number(panel.dataset.panelColumn),
        rIdx: Number(panel.dataset.panelRow),
        iIdx: Number(tab.dataset.panelTab),
      });
    },
    onPointerMoveCapture(event: PointerEvent<HTMLDivElement>) {
      const start = pointer.current;
      if (!start || start.id !== event.pointerId || (!start.dragging && !crossedThreshold(event, start))) return;

      start.dragging = true;
      const target = targetAt(event);
      if (target) options.previewPanelDrop(target.cIdx, target.rIdx, target.point, target.zone);
      else options.onPanelDragLeave();
    },
    onPointerUpCapture(event: PointerEvent<HTMLDivElement>) {
      const start = pointer.current;
      if (!start || start.id !== event.pointerId) return;

      pointer.current = null;
      suppressClick.current = start.dragging || crossedThreshold(event, start);
      const target = suppressClick.current ? targetAt(event) : null;
      if (target) options.commitPanelDrop(target.cIdx, target.rIdx, target.point, target.zone);
      else options.handleDragEnd();
    },
    onPointerCancelCapture: cancel,
    onLostPointerCapture: cancel,
    onDragStartCapture(event: React.DragEvent) {
      if (pointer.current) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    onClickCapture(event: React.MouseEvent) {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
