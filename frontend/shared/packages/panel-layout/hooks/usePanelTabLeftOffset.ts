import { useLayoutEffect, useRef } from 'react';

export function usePanelTabLeftOffset() {
  const panelRef = useRef<HTMLDivElement>(null);
  const tabListRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const tabList = tabListRef.current;
    if (!panel || !tabList) return;
    const tabBar = tabList.closest('[data-panel-tab-bar]');

    const measure = () => {
      const activeTab = tabList.querySelector('[data-panel-tab-active]');
      const tabBounds = activeTab?.getBoundingClientRect();
      const { left, right } = tabList.getBoundingClientRect();
      if (tabBounds && tabBounds.left < right) {
        panel.style.setProperty('--panel-active-tab-left-offset', `${Math.max(0, tabBounds.left - left)}px`);
        panel.style.setProperty('--panel-active-tab-right-offset', `${tabBounds.right - left}px`);
      } else {
        panel.style.removeProperty('--panel-active-tab-left-offset');
        panel.style.removeProperty('--panel-active-tab-right-offset');
      }

      const leftVisibleWidth = tabBounds ? Math.max(0, Math.min(tabBounds.right, right) - left) : 0;
      const leftDescent = tabBounds && tabBounds.left < left
        ? Math.max(0, tabBounds.height - 2 * leftVisibleWidth)
        : 0;
      panel.toggleAttribute('data-panel-tab-left-exit', leftDescent > 0);
      if (tabBounds && leftDescent > 0) {
        const bridgeOffset = left - (tabBar?.getBoundingClientRect().left ?? left);
        panel.style.setProperty('--panel-tab-left-bridge-offset', `${bridgeOffset}px`);
        panel.style.setProperty('--panel-tab-left-visible-width', `${leftVisibleWidth}px`);
        panel.style.setProperty('--panel-tab-left-visible-height', `${tabBounds.height - leftDescent}px`);
        panel.style.setProperty('--panel-tab-left-inset', `${left - tabBounds.left}px`);
        panel.style.setProperty('--panel-tab-left-descent', `${leftDescent}px`);
        panel.style.setProperty('--panel-tab-left-radius-scale', String(1 - leftDescent / tabBounds.height));
      }

      const lastTab = tabList.lastElementChild;
      const canScroll = tabList.scrollWidth > tabList.clientWidth;
      if (!activeTab || !tabBounds || !lastTab || !canScroll) {
        panel.removeAttribute('data-panel-tab-right-exit');
        return;
      }

      const endSpacing = parseFloat(getComputedStyle(lastTab).marginRight) || 0;
      const edge = Math.max(left, right - endSpacing);
      const distancePastEdge = tabBounds.right - edge;
      if (distancePastEdge <= 0 || tabBounds.width === 0) {
        panel.removeAttribute('data-panel-tab-right-exit');
        return;
      }

      const { borderTopLeftRadius, borderTopRightRadius } = getComputedStyle(activeTab);
      const contactWidth = Math.min(
        tabBounds.width,
        (parseFloat(borderTopLeftRadius) || 0) + (parseFloat(borderTopRightRadius) || 0),
      );
      const visibleWidth = Math.max(0, edge - Math.max(left, tabBounds.left));
      const descent = contactWidth > 0
        ? tabBounds.height * Math.max(0, 1 - visibleWidth / contactWidth)
        : 0;
      panel.style.setProperty('--panel-tab-right-mask-inset', `${distancePastEdge}px`);
      panel.style.setProperty('--panel-tab-right-descent', `${descent}px`);
      panel.style.setProperty('--panel-tab-right-visible-height', `${tabBounds.height - descent}px`);
      panel.style.setProperty('--panel-tab-right-radius-scale', String(tabBounds.height > 0 ? 1 - descent / tabBounds.height : 0));
      panel.setAttribute('data-panel-tab-right-exit', '');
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
