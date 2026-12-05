import { useLayoutEffect, useRef } from 'react';

export function usePanelTabLeftOffset() {
  const panelRef = useRef<HTMLDivElement>(null);
  const tabListRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const tabList = tabListRef.current;
    if (!panel || !tabList) return;

    const measure = () => {
      const activeTab = tabList.querySelector('[data-panel-tab-active]');
      const tabBounds = activeTab?.getBoundingClientRect();
      const { left, right } = tabList.getBoundingClientRect();
      if (tabBounds && tabBounds.right > left && tabBounds.left < right) {
        panel.style.setProperty('--panel-active-tab-left-offset', `${Math.max(0, tabBounds.left - left)}px`);
      } else {
        panel.style.removeProperty('--panel-active-tab-left-offset');
      }
    };

    const resizeObserver = new ResizeObserver(measure);
    const observeTabs = () => {
      resizeObserver.disconnect();
      resizeObserver.observe(tabList);
      for (const tab of tabList.children) resizeObserver.observe(tab);
      measure();
    };
    const mutationObserver = new MutationObserver(records => {
      if (records.some(record => record.type === 'childList')) {
        observeTabs();
      } else {
        measure();
      }
    });
    mutationObserver.observe(tabList, {
      childList: true,
      subtree: true,
      attributeFilter: ['data-panel-tab-active'],
    });
    tabList.addEventListener('scroll', measure, { passive: true });
    observeTabs();

    return () => {
      tabList.removeEventListener('scroll', measure);
      mutationObserver.disconnect();
      resizeObserver.disconnect();
    };
  }, []);

  return { panelRef, tabListRef };
}
