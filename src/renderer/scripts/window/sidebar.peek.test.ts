import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { initSidebarPeekTrigger } from './sidebar.peek';

const view = document.defaultView!;
const openPeek = vi.fn();

function move(clientX: number, buttons = 0) {
  document.dispatchEvent(new view.MouseEvent('mousemove', { clientX, buttons }));
}

describe('sidebar peek trigger', () => {
  beforeAll(() => initSidebarPeekTrigger(1));

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('abSidebar', { openPeek });
    openPeek.mockClear();
    document.body.innerHTML = '<div id="sidebar-container" class="collapsed peekable"></div>';
  });

  afterEach(() => {
    document.documentElement.dispatchEvent(new view.MouseEvent('mouseleave'));
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  test('opens after hovering the collapsed sidebar', () => {
    move(20);
    expect(openPeek).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(openPeek).toHaveBeenCalledExactlyOnceWith(1);
  });

  test('opens again without a mouseleave, since the panel covers the window', () => {
    move(20);
    vi.runAllTimers();
    move(20);
    vi.runAllTimers();
    expect(openPeek).toHaveBeenCalledTimes(2);
  });

  test('ignores a cursor that only crosses the sidebar', () => {
    move(20);
    move(200);
    vi.runAllTimers();
    expect(openPeek).not.toHaveBeenCalled();
  });

  test('ignores dragging and clicks', () => {
    move(20, 1);
    move(200);
    move(20);
    document.dispatchEvent(new view.MouseEvent('mousedown'));
    vi.runAllTimers();
    expect(openPeek).not.toHaveBeenCalled();
  });

  test('waits for the cursor to leave when the sidebar collapses under it', () => {
    const sidebar = document.getElementById('sidebar-container')!;
    sidebar.classList.remove('peekable');
    move(20);
    sidebar.classList.add('peekable');
    move(22);
    vi.runAllTimers();
    expect(openPeek).not.toHaveBeenCalled();

    document.documentElement.dispatchEvent(new view.MouseEvent('mouseleave'));
    move(20);
    vi.runAllTimers();
    expect(openPeek).toHaveBeenCalledOnce();
  });
});
