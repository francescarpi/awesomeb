import type { ISidebarPeekData, TWindowId } from '~/types';
import { LAYOUT_MARGIN, SIDEBAR_COLLAPSED_WIDTH } from '~/constants';

const OPEN_DELAY = 150;
const STRIP_WIDTH = SIDEBAR_COLLAPSED_WIDTH + LAYOUT_MARGIN;

export function initSidebarPeekTrigger(winId: TWindowId) {
  let inside = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  const isPeekable = () =>
    !!document.getElementById('sidebar-container')?.classList.contains('peekable');

  document.addEventListener('mousemove', (event) => {
    const wasInside = inside;
    inside = event.clientX < STRIP_WIDTH;

    if (!inside) {
      cancel();
      return;
    }
    if (wasInside || event.buttons !== 0 || !isPeekable()) {
      return;
    }

    cancel();
    timer = setTimeout(() => {
      inside = false;
      if (isPeekable()) {
        abSidebar.openPeek(winId);
      }
    }, OPEN_DELAY);
  });

  document.documentElement.addEventListener('mouseleave', () => {
    inside = false;
    cancel();
  });

  document.addEventListener('mousedown', cancel, true);
}

export function initSidebarPeekDragging(winId: TWindowId) {
  let dragging = false;

  const setDragging = (value: boolean) => {
    if (dragging === value) {
      return;
    }
    dragging = value;
    abSidebar.setPeekDragging(winId, value);
  };

  window.addEventListener('dragstart', () => setDragging(true));
  window.addEventListener('dragend', () => setDragging(false));
  window.addEventListener('drop', () => setDragging(false), true);
  window.addEventListener('mousemove', (event) => {
    if (event.buttons === 0) {
      setDragging(false);
    }
  });
}

export function updateSidebarPeekLayout({ width, windowWidth }: ISidebarPeekData) {
  const canvas = document.getElementById('sidebar-peek-canvas') as HTMLDivElement;
  const sidebar = document.getElementById('sidebar-container') as HTMLDivElement;
  canvas.style.width = `${windowWidth}px`;
  sidebar.style.width = `${width - LAYOUT_MARGIN}px`;
  document.documentElement.style.setProperty('--sidebar-width', `${width}px`);
}
