import { expect, test, describe, vi, beforeEach } from 'vitest';
import { Browser, partitions, Window } from '@/core';
import {
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
} from '~/constants';

describe('Sidebar resize', () => {
  let browser: Browser;
  let window: Window;

  function setWindowWidth(width: number) {
    vi.spyOn(window.bw, 'getBounds').mockReturnValue({ x: 0, y: 0, width, height: 800 });
  }

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
    setWindowWidth(1600);
  });

  test('starts at the default width', () => {
    expect(window.sidebarWidth).toBe(SIDEBAR_DEFAULT_WIDTH);
  });

  test('resizes within the limits without animating', () => {
    const spy = vi.spyOn(window.eventsChannel, 'emit');

    window.resizeSidebar(window, 320);

    expect(window.sidebarWidth).toBe(320);
    expect(spy).toHaveBeenCalledWith('window:layout-did-change', window, { animate: false });
  });

  test('clamps to the minimum width', () => {
    window.resizeSidebar(window, 50);

    expect(window.sidebarWidth).toBe(SIDEBAR_MIN_WIDTH);
    expect(window.sidebarCollapsed).toBe(false);
  });

  test('clamps to the absolute maximum width', () => {
    window.resizeSidebar(window, 2000);

    expect(window.sidebarWidth).toBe(SIDEBAR_MAX_WIDTH);
  });

  test('clamps to a fraction of the window width', () => {
    setWindowWidth(900);

    window.resizeSidebar(window, 2000);

    expect(window.sidebarWidth).toBe(360);
  });

  test('keeps the preferred width when the window shrinks and grows back', () => {
    window.resizeSidebar(window, 450);
    setWindowWidth(900);

    expect(window.sidebarWidth).toBe(360);
    expect(window.preferredSidebarWidth).toBe(450);

    setWindowWidth(1600);
    expect(window.sidebarWidth).toBe(450);
  });

  test('replaces the preferred width when dragged to the clamped maximum', () => {
    window.resizeSidebar(window, 450);
    setWindowWidth(900);
    const spy = vi.spyOn(window.eventsChannel, 'emit');

    window.resizeSidebar(window, 2000);

    expect(spy).not.toHaveBeenCalled();
    expect(window.preferredSidebarWidth).toBe(360);

    setWindowWidth(1600);
    expect(window.sidebarWidth).toBe(360);
  });

  test('never collapses when dragged below the minimum', () => {
    window.resizeSidebar(window, 0);

    expect(window.sidebarCollapsed).toBe(false);
    expect(window.sidebarWidth).toBe(SIDEBAR_MIN_WIDTH);
  });

  test('ignores resizes while the sidebar is collapsed and keeps the width', () => {
    window.resizeSidebar(window, 300);
    window.toggleSidebar(window);
    const spy = vi.spyOn(window.eventsChannel, 'emit');

    window.resizeSidebar(window, 400);

    expect(spy).not.toHaveBeenCalled();
    expect(window.sidebarWidth).toBe(SIDEBAR_COLLAPSED_WIDTH);

    window.toggleSidebar(window);
    expect(window.sidebarWidth).toBe(300);
  });

  test('does not emit when the width does not change', () => {
    window.resizeSidebar(window, 300);
    const spy = vi.spyOn(window.eventsChannel, 'emit');

    window.resizeSidebar(window, 300);
    window.resizeSidebar(window, 300.2);

    expect(spy).not.toHaveBeenCalled();
  });

  test('ignores resizes while the area is maximized', () => {
    window.toggleMaximizeArea(window);
    const spy = vi.spyOn(window.eventsChannel, 'emit');

    window.resizeSidebar(window, 300);

    expect(spy).not.toHaveBeenCalled();
  });

  test('ignores non finite widths', () => {
    window.resizeSidebar(window, Number.NaN);

    expect(window.sidebarWidth).toBe(SIDEBAR_DEFAULT_WIDTH);
  });

  test('resets to the default width', () => {
    window.resizeSidebar(window, 400);
    window.resetSidebarWidth(window);

    expect(window.sidebarWidth).toBe(SIDEBAR_DEFAULT_WIDTH);
  });

  test('restores the width from the window props', () => {
    const restored = browser.createWindow(2, { sidebarWidth: 300 });
    vi.spyOn(restored.bw, 'getBounds').mockReturnValue({ x: 0, y: 0, width: 1600, height: 800 });

    expect(restored.sidebarWidth).toBe(300);
    expect(restored.preferredSidebarWidth).toBe(300);
  });
});
