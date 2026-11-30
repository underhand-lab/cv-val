import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}

const getSnapshot = () => document.querySelector('[data-workspace-popup]') !== null;
const getServerSnapshot = () => false;

export function useWorkspacePopup() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
