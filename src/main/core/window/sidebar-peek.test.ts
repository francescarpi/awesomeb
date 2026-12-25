import { screen } from 'electron';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Browser, partitions, Window } from '@/core';
import { config } from '@/core/config';
import {
  LAYOUT_ANIMATION_DURATION,
  LAYOUT_MARGIN,
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_DEFAULT_WIDTH,
} from '~/constants';
import { SIDEBAR_PEEK_VIEW_ID, SidebarPeekView } from './sidebar-peek';

const CLOSE_TIME = 1000;

describe('Sidebar peek', () => {
  let browser: Browser;
  let window: Window;

  const view = () => window.getView<SidebarPeekView>(SIDEBAR_PEEK_VIEW_ID);
  const moveCursor = (x: number, y = 300) =>
    vi.spyOn(screen, 'getCursorScreenPoint').mockReturnValue({ x, y });

  function openPeek() {
    window.sidebarPeek.open();
    window.sidebarPeek.markReady();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1, { sidebarCollapsed: true });
    window.createDefaultDesktops();
    vi.spyOn(window.bw, 'getBounds').mockReturnValue({ x: 0, y: 0, width: 1600, height: 800 });
    moveCursor(20);
  });

  afterEach(() => {
    window.sidebarPeek.close();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  test('opens over the tabs without changing the tabs area', () => {
    const area = window.tabsArea;

    openPeek();
    vi.advanceTimersByTime(LAYOUT_ANIMATION_DURATION * 2);

    expect(window.sidebarPeek.isOpen).toBe(true);
    expect(view()?.bounds.width).toBe(SIDEBAR_DEFAULT_WIDTH + LAYOUT_MARGIN);
    expect(window.tabsArea).toEqual(area);
    expect(window.sidebarCollapsed).toBe(true);
  });

  test('waits for the page and skips opening when the cursor has left', () => {
    window.sidebarPeek.open();
    expect(window.sidebarPeek.isOpen).toBe(false);

    moveCursor(700);
    window.sidebarPeek.markReady();

    expect(window.sidebarPeek.isOpen).toBe(false);
  });

  test('does not open while the sidebar is expanded', () => {
    window.toggleSidebar(window);
    openPeek();
    expect(window.sidebarPeek.isOpen).toBe(false);
  });

  test('does not open while the area is maximized', () => {
    window.toggleSidebar(window);
    window.toggleMaximizeArea(window);
    openPeek();
    expect(window.sidebarPeek.isOpen).toBe(false);
  });

  test('does not open when disabled in the settings', () => {
    const getProperty = config.getProperty.bind(config);
    vi.spyOn(config, 'getProperty').mockImplementation((key) =>
      key === 'sidebarHoverPeek' ? (false as never) : getProperty(key),
    );
    openPeek();
    expect(window.sidebarPeek.isOpen).toBe(false);
  });

  test('stays open inside the panel and closes after leaving it', () => {
    openPeek();
    moveCursor(SIDEBAR_DEFAULT_WIDTH);
    vi.advanceTimersByTime(CLOSE_TIME);
    expect(window.sidebarPeek.isOpen).toBe(true);

    moveCursor(700);
    vi.advanceTimersByTime(CLOSE_TIME);
    expect(window.sidebarPeek.isOpen).toBe(false);
    expect(view()?.targetBounds.width).toBe(SIDEBAR_COLLAPSED_WIDTH + LAYOUT_MARGIN);
  });

  test.each(['menu', 'drag'] as const)('stays open while held by a %s', (reason) => {
    openPeek();
    window.sidebarPeek.hold(reason);
    moveCursor(700);
    vi.advanceTimersByTime(CLOSE_TIME);
    window.sidebarPeek.onWindowBlur();
    expect(window.sidebarPeek.isOpen).toBe(true);

    window.sidebarPeek.release(reason);
    vi.advanceTimersByTime(CLOSE_TIME);
    expect(window.sidebarPeek.isOpen).toBe(false);
  });

  test('closes when the window loses the focus', () => {
    openPeek();
    window.sidebarPeek.onWindowBlur();
    expect(window.sidebarPeek.isOpen).toBe(false);
  });

  test('closes when the sidebar is pinned open', () => {
    openPeek();
    window.toggleSidebar(window);
    expect(window.sidebarPeek.isOpen).toBe(false);
    expect(window.sidebarCollapsed).toBe(false);
  });

  test('sends the emoji picker request only to the open panel', () => {
    openPeek();
    const peekSend = vi.spyOn(window.sidebarPeek, 'send');
    const windowSend = vi.spyOn(window, 'sendMessage');

    window.openEmojiPicker(7);

    expect(peekSend).toHaveBeenCalledWith('tabs:open-emoji-picker', 7);
    expect(windowSend).not.toHaveBeenCalled();
  });
});
