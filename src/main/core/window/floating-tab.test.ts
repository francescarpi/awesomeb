import { expect, test, describe, vi, beforeEach } from 'vitest';
import { Browser, partitions, Tab, Window } from '@/core';
import {
  FLOATING_TAB_BORDER,
  FLOATING_TAB_HEADER_HEIGHT,
  FLOATING_TAB_MIN_HEIGHT,
  FLOATING_TAB_MIN_WIDTH,
} from '~/constants';
import { FLOATING_TAB_VIEW_ID } from './floating-tab';
import { getCommand } from '@/core/commands';
import { checkIfRequireAttention } from '@/core/tab/events';

describe('Floating tab', () => {
  let browser: Browser;
  let window: Window;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
  });

  async function openActiveTab(url: string) {
    const result = await browser.openURL(url);
    await window.selectTab(result!.tab.id);
    return result!;
  }

  function trackChildViews() {
    const children: unknown[] = [];
    Object.assign(window.bw, {
      contentView: {
        children,
        addChildView: (view: unknown, index?: number) => {
          const at = children.indexOf(view);
          if (at !== -1) children.splice(at, 1);
          children.splice(index ?? children.length, 0, view);
        },
        removeChildView: (view: unknown) => {
          const at = children.indexOf(view);
          if (at !== -1) children.splice(at, 1);
        },
      },
    });
  }

  test('marks a tab and creates the frame view', async () => {
    const { tab } = await openActiveTab('http://example.com');
    const spy = vi.fn();
    window.eventsChannel.on('window:floating-tab-did-change', spy);

    expect(window.setFloatingTab(tab.id)).toBe(true);

    expect(window.isFloatingTab(tab.id)).toBe(true);
    expect(window.floatingTab?.tab).toBe(tab);
    expect(window.hasView(FLOATING_TAB_VIEW_ID)).toBe(true);
    expect(spy).toHaveBeenCalledWith(window);
  });

  test('marking another tab unmarks the previous one', async () => {
    const first = await openActiveTab('http://one.example');
    const second = await openActiveTab('http://two.example');

    window.setFloatingTab(first.tab.id);
    window.setFloatingTab(second.tab.id);

    expect(window.isFloatingTab(first.tab.id)).toBe(false);
    expect(window.isFloatingTab(second.tab.id)).toBe(true);
  });

  test('unmarking removes the frame view', async () => {
    const { tab } = await openActiveTab('http://example.com');
    window.setFloatingTab(tab.id);

    window.setFloatingTab(null);

    expect(window.floatingTab).toBeNull();
    expect(window.hasView(FLOATING_TAB_VIEW_ID)).toBe(false);
  });

  test('refuses suspended tabs', async () => {
    const { tab } = await openActiveTab('http://example.com');
    await window.suspendTab(tab.id);

    expect(window.setFloatingTab(tab.id)).toBe(false);
    expect(window.floatingTab).toBeNull();
  });

  test('is only shown on other desktops', async () => {
    const { tab, desktop } = await openActiveTab('http://example.com');
    window.setFloatingTab(tab.id);

    expect(window.selectedDesktop).toBe(desktop);
    expect(window.floatingTabShown).toBeNull();

    window.selectDesktop(desktop.id + 1);
    expect(window.floatingTabShown?.tab).toBe(tab);

    window.selectDesktop(desktop.id);
    expect(window.floatingTabShown).toBeNull();
  });

  test('does not require attention while its content is shown floating', async () => {
    const { tab, desktop } = await openActiveTab('http://example.com');
    window.setFloatingTab(tab.id);
    window.selectDesktop(desktop.id + 1);
    window.renderViews();

    checkIfRequireAttention(browser, tab);

    expect(tab.requireAttention).toBe(false);
    expect(desktop.requireAttention).toBe(false);
  });

  test('requires attention while the floating tab is collapsed', async () => {
    const { tab, desktop } = await openActiveTab('http://example.com');
    window.setFloatingTab(tab.id);
    window.selectDesktop(desktop.id + 1);
    window.toggleFloatingTabCollapsed();
    vi.spyOn(browser, 'selectedDesktop', 'get').mockReturnValue({
      window,
      desktop: window.selectedDesktop,
    });

    checkIfRequireAttention(browser, tab);

    expect(tab.requireAttention).toBe(true);
  });

  test('clears the attention when the floating tab content is shown', async () => {
    const { tab, desktop } = await openActiveTab('http://example.com');
    window.setFloatingTab(tab.id);
    window.selectDesktop(desktop.id + 1);
    window.toggleFloatingTabCollapsed();
    tab.setRequireAttention(true);
    expect(tab.requireAttention).toBe(true);

    window.toggleFloatingTabCollapsed();

    expect(tab.requireAttention).toBe(false);
  });

  test('renders the tab inside the frame on other desktops', async () => {
    const { tab, desktop } = await openActiveTab('http://example.com');
    window.setFloatingTab(tab.id);
    window.selectDesktop(desktop.id + 1);
    window.renderViews();

    const frame = window.floatingBounds;
    expect(tab.bounds).toEqual({
      x: frame.x + FLOATING_TAB_BORDER,
      y: frame.y + FLOATING_TAB_HEADER_HEIGHT,
      width: frame.width - FLOATING_TAB_BORDER * 2,
      height: frame.height - FLOATING_TAB_HEADER_HEIGHT - FLOATING_TAB_BORDER,
    });
  });

  test('collapsing keeps only the header and survives desktop changes', async () => {
    const { tab, desktop } = await openActiveTab('http://example.com');
    window.setFloatingTab(tab.id);
    window.selectDesktop(desktop.id + 1);
    const full = window.floatingBounds;

    window.toggleFloatingTabCollapsed();

    expect(window.floatingCollapsed).toBe(true);
    expect(window.floatingTabShown?.tab).toBe(tab);
    expect(window.floatingTabContentShown).toBeNull();
    expect(window.floatingFrameBounds).toEqual({ ...full, height: FLOATING_TAB_HEADER_HEIGHT });
    expect(browser.renderer.floatingTabData(window)?.collapsed).toBe(true);

    window.selectDesktop(desktop.id + 2);
    expect(window.floatingCollapsed).toBe(true);

    window.toggleFloatingTabCollapsed();
    expect(window.floatingTabContentShown?.tab).toBe(tab);
    expect(window.floatingFrameBounds).toEqual(full);
  });

  test('moving a collapsed frame keeps the expanded size', async () => {
    const { tab, desktop } = await openActiveTab('http://example.com');
    window.setFloatingTab(tab.id);
    window.selectDesktop(desktop.id + 1);
    window.setFloatingBounds({ x: 10, y: 10, width: 300, height: 250 });
    window.toggleFloatingTabCollapsed();

    const { height: winHeight } = window.bounds;
    const applied = window.setFloatingBounds({
      x: 20,
      y: 5000,
      width: 300,
      height: FLOATING_TAB_HEADER_HEIGHT,
    });

    expect(applied).toEqual({
      x: 20,
      y: winHeight - FLOATING_TAB_HEADER_HEIGHT,
      width: 300,
      height: FLOATING_TAB_HEADER_HEIGHT,
    });

    window.toggleFloatingTabCollapsed();
    expect(window.floatingBounds).toEqual({ x: 20, y: winHeight - 250, width: 300, height: 250 });
  });

  test('marking a tab starts expanded', async () => {
    const first = await openActiveTab('http://one.example');
    const second = await openActiveTab('http://two.example');
    window.setFloatingTab(first.tab.id);
    window.toggleFloatingTabCollapsed();

    window.setFloatingTab(second.tab.id);

    expect(window.floatingCollapsed).toBe(false);
  });

  test('is hidden while its desktop is locked', async () => {
    const { tab, desktop } = await openActiveTab('http://example.com');
    window.setFloatingTab(tab.id);
    desktop.setPassword('s3cret');

    window.selectDesktop(desktop.id + 1);

    expect(window.floatingTabShown).toBeNull();
    expect(browser.renderer.floatingTabData(window)).toBeNull();
  });

  test('closing the tab unmarks it', async () => {
    const { tab } = await openActiveTab('http://example.com');
    window.setFloatingTab(tab.id);

    await browser.closeTab(tab.id);

    expect(window.floatingTab).toBeNull();
  });

  test('suspending the tab unmarks it', async () => {
    const { tab } = await openActiveTab('http://example.com');
    window.setFloatingTab(tab.id);

    await window.suspendTab(tab.id);

    expect(window.floatingTab).toBeNull();
  });

  test('bounds are clamped to the window and the minimum size', async () => {
    const { tab } = await openActiveTab('http://example.com');
    window.setFloatingTab(tab.id);
    const { width: winWidth, height: winHeight } = window.bounds;

    const small = window.setFloatingBounds({ x: -50, y: -50, width: 10, height: 10 });
    expect(small).toEqual({
      x: 0,
      y: 0,
      width: FLOATING_TAB_MIN_WIDTH,
      height: FLOATING_TAB_MIN_HEIGHT,
    });

    const outside = window.setFloatingBounds({ x: 5000, y: 5000, width: 300, height: 250 });
    expect(outside).toEqual({ x: winWidth - 300, y: winHeight - 250, width: 300, height: 250 });
  });

  test('toggle command marks and unmarks the tab', async () => {
    const { tab } = await openActiveTab('http://example.com');

    await browser.performCommand(window, 'toggle-floating-tab', { tabId: tab.id });
    expect(window.isFloatingTab(tab.id)).toBe(true);

    await browser.performCommand(window, 'toggle-floating-tab', { tabId: tab.id });
    expect(window.isFloatingTab(tab.id)).toBe(false);
  });

  test('renderer data describes the tab and its desktop', async () => {
    const { tab, desktop } = await openActiveTab('http://example.com');
    desktop.setName('W', 'Work');
    window.setFloatingTab(tab.id);

    expect(browser.renderer.floatingTabData(window)).toMatchObject({
      tabId: tab.id,
      url: 'http://example.com/',
      desktopId: desktop.id,
      desktopLabel: 'Work',
      bounds: window.floatingBounds,
    });
  });

  test('a tab opened on another desktop does not cover it', async () => {
    trackChildViews();

    const { tab, desktop } = await openActiveTab('http://example.com');
    window.addView(tab);
    window.setFloatingTab(tab.id);
    window.selectDesktop(desktop.id + 1);
    window.renderViews();

    const other = await openActiveTab('http://other.example');
    window.addView(other.tab);
    window.renderViews();

    const frameIndex = window.viewIndex(FLOATING_TAB_VIEW_ID);
    expect(frameIndex).toBeGreaterThan(window.viewIndex(other.tab.viewId));
    expect(window.viewIndex(tab.viewId)).toBeGreaterThan(frameIndex);
  });

  test('sidebar data flags the floating tab', async () => {
    const { tab, desktop, tabContainer } = await openActiveTab('http://example.com');
    window.setFloatingTab(tab.id);

    expect(browser.renderer.tab(window, desktop, tabContainer, tab).floating).toBe(true);

    window.setFloatingTab(null);
    expect(browser.renderer.tab(window, desktop, tabContainer, tab).floating).toBe(false);
  });

  test('commands act on the floating tab while it has focus', async () => {
    const floating = await openActiveTab('http://floating.example');
    window.setFloatingTab(floating.tab.id);
    window.selectDesktop(floating.desktop.id + 1);
    const other = await openActiveTab('http://other.example');
    window.renderViews();
    vi.spyOn(floating.tab.webContents, 'isFocused').mockReturnValue(true);

    await browser.performCommand(window, 'close-tab');

    expect(floating.tab.isClosed).toBe(true);
    expect(other.tab.isClosed).toBe(false);
    expect(window.selectedDesktop).toBe(other.desktop);
  });

  test('fullscreen requested by the floating tab shows it fullscreen', async () => {
    const floating = await openActiveTab('http://floating.example');
    window.setFloatingTab(floating.tab.id);
    window.selectDesktop(floating.desktop.id + 1);
    await openActiveTab('http://other.example');

    window.setFullScreenTab(floating.tab.id);
    window.setFullScreen(true);

    expect(window.floatingFullScreen).toBe(true);
    expect(window.floatingFrameShown).toBe(false);
    const { width, height } = window.bounds;
    expect(floating.tab.bounds).toEqual({ x: 0, y: 0, width, height });

    window.setFullScreen(false);
    expect(window.floatingFullScreen).toBe(false);
    expect(window.floatingFrameShown).toBe(true);
    expect(floating.tab.bounds).toEqual(window.floatingContentBounds);
  });

  test('fullscreen requested by another tab hides the floating window', async () => {
    const floating = await openActiveTab('http://floating.example');
    window.setFloatingTab(floating.tab.id);
    window.selectDesktop(floating.desktop.id + 1);
    const other = await openActiveTab('http://other.example');

    window.setFullScreenTab(other.tab.id);
    window.setFullScreen(true);

    expect(window.floatingTabShown).toBeNull();
    expect(window.floatingFrameShown).toBe(false);
  });

  test('raising it does not cover views opened above the tabs', async () => {
    trackChildViews();
    const floating = await openActiveTab('http://floating.example');
    window.addView(floating.tab);
    window.setFloatingTab(floating.tab.id);
    window.selectDesktop(floating.desktop.id + 1);
    window.renderViews();

    window.moveViewToTop('tab-switcher');
    const other = await openActiveTab('http://other.example');
    window.addView(other.tab);
    window.moveViewToTop('tab-switcher');
    window.renderViews();

    expect(window.viewIndex(FLOATING_TAB_VIEW_ID)).toBeGreaterThan(
      window.viewIndex(other.tab.viewId),
    );
    expect(window.viewIndex('tab-switcher')).toBeGreaterThan(window.viewIndex(floating.tab.viewId));
  });

  test('overlays of the floating tab are visible inside it', async () => {
    const floating = await openActiveTab('http://floating.example');
    window.setFloatingTab(floating.tab.id);
    window.selectDesktop(floating.desktop.id + 1);
    await openActiveTab('http://other.example');

    expect(window.isTabOverlayVisible(floating.tab)).toBe(true);

    window.toggleFloatingTabCollapsed();
    expect(window.isTabOverlayVisible(floating.tab)).toBe(false);
  });

  test('an overlay added later on the selected tab does not cover it', async () => {
    trackChildViews();
    const floating = await openActiveTab('http://floating.example');
    window.addView(floating.tab);
    window.setFloatingTab(floating.tab.id);
    window.selectDesktop(floating.desktop.id + 1);
    const other = await openActiveTab('http://other.example');
    window.addView(other.tab);
    window.renderViews();

    other.tab.setFailLoad(-105, 'NAME_NOT_RESOLVED', 'http://other.example');

    expect(window.viewIndex(FLOATING_TAB_VIEW_ID)).toBeGreaterThan(
      window.viewIndex(`${other.tab.viewId}fail-load`),
    );
  });

  test('overlays of the selected tab are hidden while the floating tab is fullscreen', async () => {
    const floating = await openActiveTab('http://floating.example');
    window.setFloatingTab(floating.tab.id);
    window.selectDesktop(floating.desktop.id + 1);
    const other = await openActiveTab('http://other.example');

    window.setFullScreenTab(floating.tab.id);
    window.setFullScreen(true);

    expect(window.isTabOverlayVisible(other.tab)).toBe(false);
    expect(window.isTabOverlayVisible(floating.tab)).toBe(true);
  });

  test('on an empty desktop it stays below the other views', async () => {
    trackChildViews();
    window.moveViewToTop('tab-switcher');
    const floating = await openActiveTab('http://floating.example');
    window.addView(floating.tab);
    window.setFloatingTab(floating.tab.id);

    window.selectDesktop(floating.desktop.id + 1);
    window.renderViews();

    expect(window.viewIndex('tab-switcher')).toBeGreaterThan(window.viewIndex(floating.tab.viewId));
  });

  test('moving it also moves the overlays of the floating tab', async () => {
    const floating = await openActiveTab('http://floating.example');
    window.setFloatingTab(floating.tab.id);
    window.selectDesktop(floating.desktop.id + 1);
    await openActiveTab('http://other.example');
    floating.tab.setFailLoad(-105, 'NAME_NOT_RESOLVED', 'http://floating.example');
    window.renderViews();

    window.setFloatingBounds({ x: 100, y: 120, width: 500, height: 340 });

    const overlay = window.getView<Tab>(`${floating.tab.viewId}fail-load`)!;
    expect(overlay.bounds).toEqual(floating.tab.targetBounds);
  });

  test('commands with the floating tab focused get its desktop and container', async () => {
    const floating = await openActiveTab('http://floating.example');
    window.setFloatingTab(floating.tab.id);
    window.selectDesktop(floating.desktop.id + 1);
    await openActiveTab('http://other.example');
    window.renderViews();
    vi.spyOn(floating.tab.webContents, 'isFocused').mockReturnValue(true);

    const handler = vi.spyOn(getCommand('close-tab-children')!, 'handler').mockResolvedValue(null);
    await browser.performCommand(window, 'close-tab-children');

    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({
        tab: floating.tab,
        desktop: floating.desktop,
        tabContainer: floating.tabContainer,
      }),
    );
  });

  test('it is not lowered while the fullscreen tab is still unknown', async () => {
    trackChildViews();
    const floating = await openActiveTab('http://floating.example');
    window.addView(floating.tab);
    window.setFloatingTab(floating.tab.id);
    window.selectDesktop(floating.desktop.id + 1);
    const other = await openActiveTab('http://other.example');
    window.addView(other.tab);
    window.renderViews();
    const index = window.viewIndex(floating.tab.viewId);

    window.setFullScreen(true);
    expect(window.viewIndex(floating.tab.viewId)).toBe(index);

    window.setFullScreenTab(floating.tab.id);
    expect(window.floatingFullScreen).toBe(true);
  });

  test('a url opened on the floating tab desktop selects it in its window', async () => {
    const floating = await openActiveTab('http://floating.example');
    window.setFloatingTab(floating.tab.id);
    window.selectDesktop(floating.desktop.id + 1);
    await openActiveTab('http://other.example');

    const opened = await browser.openURL('http://linked.example', {
      targetId: `desktop-${floating.desktop.id}`,
      window,
      selectTab: true,
    });

    expect(opened?.desktop).toBe(floating.desktop);
    expect(window.selectedDesktop).toBe(floating.desktop);
    expect(window.selectedTab?.tab).toBe(opened?.tab);
  });
});
