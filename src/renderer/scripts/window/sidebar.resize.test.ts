import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest';
import { initSidebarResizer } from './sidebar.resize';

const view = document.defaultView!;

function pointerEvent(type: string, init: { clientX?: number; buttons?: number; button?: number }) {
  const event = new view.MouseEvent(type, {
    bubbles: true,
    clientX: init.clientX ?? 0,
    buttons: init.buttons ?? 0,
    button: init.button ?? 0,
  });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  return event;
}

describe('initSidebarResizer', () => {
  let resizer: HTMLDivElement;
  let captured: boolean;
  const resizeSidebar = vi.fn();
  const resetSidebarWidth = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', view);
    vi.stubGlobal('getComputedStyle', view.getComputedStyle.bind(view));
    vi.stubGlobal('abWindow', { resizeSidebar, resetSidebarWidth });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) =>
      setTimeout(() => cb(0), 16),
    );
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
    document.body.innerHTML = '<div id="sidebar-resizer"></div>';
    document.documentElement.style.setProperty('--sidebar-width', '255px');
    resizer = document.getElementById('sidebar-resizer') as HTMLDivElement;
    captured = false;
    resizer.setPointerCapture = () => {
      captured = true;
    };
    resizer.releasePointerCapture = () => {
      captured = false;
    };
    resizer.hasPointerCapture = () => captured;
    initSidebarResizer(1);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resizeSidebar.mockReset();
    resetSidebarWidth.mockReset();
    document.body.innerHTML = '';
    document.documentElement.classList.remove('sidebar-resizing');
  });

  function startDrag() {
    resizer.dispatchEvent(pointerEvent('pointerdown', { clientX: 259, buttons: 1 }));
  }

  test('resizes while the primary button is held', () => {
    startDrag();
    resizer.dispatchEvent(pointerEvent('pointermove', { clientX: 324, buttons: 1 }));
    vi.advanceTimersByTime(16);

    expect(resizeSidebar).toHaveBeenCalledWith(1, 320);
    expect(document.documentElement.classList.contains('sidebar-resizing')).toBe(true);
  });

  test('ends the drag when a move arrives without the primary button', () => {
    startDrag();
    resizer.dispatchEvent(pointerEvent('pointermove', { clientX: 324, buttons: 0 }));
    vi.advanceTimersByTime(16);
    resizer.dispatchEvent(pointerEvent('pointermove', { clientX: 400, buttons: 1 }));
    vi.advanceTimersByTime(16);

    expect(resizeSidebar).not.toHaveBeenCalled();
    expect(document.documentElement.classList.contains('sidebar-resizing')).toBe(false);
  });

  test('ends the drag when the window loses focus', () => {
    startDrag();
    view.dispatchEvent(new view.Event('blur'));
    resizer.dispatchEvent(pointerEvent('pointermove', { clientX: 400, buttons: 1 }));
    vi.advanceTimersByTime(16);

    expect(resizeSidebar).not.toHaveBeenCalled();
    expect(document.documentElement.classList.contains('sidebar-resizing')).toBe(false);
  });

  test('resets the width on double click', () => {
    resizer.dispatchEvent(new view.MouseEvent('dblclick', { bubbles: true }));

    expect(resetSidebarWidth).toHaveBeenCalledWith(1);
  });
});
