import type { TWindowId } from '~/types';
import { initResizeHandle } from './resize-handle';

function currentSidebarWidth(): number {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--sidebar-width');
  return parseFloat(value) || 0;
}

export function initSidebarResizer(winId: TWindowId) {
  const resizer = document.getElementById('sidebar-resizer');
  if (!resizer) {
    return;
  }

  let grabOffset = 0;

  initResizeHandle(resizer, {
    resizingClass: () => 'sidebar-resizing',
    begin: (event) => {
      grabOffset = event.clientX - currentSidebarWidth();
      return true;
    },
    value: (event) => Math.round(event.clientX - grabOffset),
    apply: (width) => abWindow.resizeSidebar(winId, width),
    reset: () => abWindow.resetSidebarWidth(winId),
  });
}
