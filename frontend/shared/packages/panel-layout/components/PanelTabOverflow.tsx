import { useEffect, useRef, useState, type ReactNode } from 'react';

export type TabFadeMode = boolean | 'always' | 'right' | 'overflow-right';

export function PanelTabOverflow({ mode, children }: { mode?: TabFadeMode; children: ReactNode }) {
  const wrapper = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    if (mode !== true && mode !== 'overflow-right') return;
    const viewport = wrapper.current?.firstElementChild;
    if (!viewport) return;
    const measure = () => {
      const maxScroll = viewport.scrollWidth - viewport.clientWidth;
      const rtl = getComputedStyle(viewport).direction === 'rtl';
      const offset = Math.abs(viewport.scrollLeft);
      const left = rtl ? maxScroll - offset > 1 : offset > 1;
      const right = rtl ? offset > 1 : maxScroll - offset > 1;
      setEdges(previous => previous.left === left && previous.right === right ? previous : { left, right });
    };
    const observer = new ResizeObserver(measure);
    const observeTabs = () => {
      observer.disconnect();
      observer.observe(viewport);
      for (const tab of Array.from(viewport.children)) observer.observe(tab);
      measure();
    };
    const childObserver = new MutationObserver(observeTabs);
    childObserver.observe(viewport, { childList: true });
    viewport.addEventListener('scroll', measure, { passive: true });
    observeTabs();
    return () => {
      viewport.removeEventListener('scroll', measure);
      childObserver.disconnect();
      observer.disconnect();
    };
  }, [mode]);

  if (!mode) return <>{children}</>;
  const always = mode === 'always';
  return <div ref={wrapper} className="panel-layout-tab-overflow">
    {children}
    {(always || (mode === true && edges.left)) && <div className="panel-layout-tab-fade is-left" aria-hidden="true" />}
    {(always || mode === 'right' || edges.right) && <div className="panel-layout-tab-fade is-right" aria-hidden="true" />}
  </div>;
}
