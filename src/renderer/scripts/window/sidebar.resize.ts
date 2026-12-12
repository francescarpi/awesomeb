import type { TWindowId } from '~/types';

const RESIZING_CLASS = 'sidebar-resizing';

function currentSidebarWidth(): number {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--sidebar-width');
  return parseFloat(value) || 0;
}

export function initSidebarResizer(winId: TWindowId) {
  const resizer = document.getElementById('sidebar-resizer');
  if (!resizer) {
    return;
  }

  let pointerId: number | null = null;
  let grabOffset = 0;
  let pendingWidth: number | null = null;
  let frame: number | null = null;

  const flush = () => {
    frame = null;
    if (pendingWidth === null) {
      return;
    }
    abWindow.resizeSidebar(winId, pendingWidth);
    pendingWidth = null;
  };

  const schedule = (width: number) => {
    pendingWidth = width;
    if (frame === null) {
      frame = requestAnimationFrame(flush);
    }
  };

  const stop = () => {
    if (pointerId === null) {
      return;
    }
    if (resizer.hasPointerCapture(pointerId)) {
      resizer.releasePointerCapture(pointerId);
    }
    pointerId = null;
    if (frame !== null) {
      cancelAnimationFrame(frame);
    }
    flush();
    document.documentElement.classList.remove(RESIZING_CLASS);
  };

  resizer.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.detail > 1) {
      return;
    }
    event.preventDefault();
    pointerId = event.pointerId;
    grabOffset = event.clientX - currentSidebarWidth();
    resizer.setPointerCapture(event.pointerId);
    document.documentElement.classList.add(RESIZING_CLASS);
  });

  resizer.addEventListener('pointermove', (event) => {
    if (event.pointerId !== pointerId) {
      return;
    }
    if ((event.buttons & 1) === 0) {
      stop();
      return;
    }
    schedule(Math.round(event.clientX - grabOffset));
  });

  resizer.addEventListener('pointerup', stop);
  resizer.addEventListener('pointercancel', stop);
  resizer.addEventListener('lostpointercapture', stop);
  window.addEventListener('blur', stop);

  resizer.addEventListener('dblclick', () => {
    stop();
    abWindow.resetSidebarWidth(winId);
  });
}
