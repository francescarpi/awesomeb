import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest';
import { applyTheme, updateLayout, setInstantLayout } from './helpers';
import type { ILayoutData } from '~/types';
import { LAYOUT_ANIMATION_DURATION, LAYOUT_MARGIN, BORDER_WIDTH } from '~/constants';

function buildLayoutData(overrides: Partial<ILayoutData> = {}): ILayoutData {
  return {
    sidebarCollapsed: false,
    areaMaximized: false,
    bookmarksBarVisible: false,
    hasVisibleTabs: true,
    selectedTabBounds: { x: 100, y: 50, width: 800, height: 600 },
    selectedTabPartitionColor: '#ff0000',
    sidebarWidth: 255,
    sidebarPeek: { enabled: true, width: 255, windowWidth: 1200 },
    splitDividers: [],
    animated: false,
    ...overrides,
  };
}

function mountLayoutDom() {
  document.body.innerHTML = `
    <div id="sidebar-container"></div>
    <div id="sidebar-resizer"></div>
    <div id="url-container"></div>
    <div id="tab-container-selected" class="hidden"></div>
  `;
}

describe('updateLayout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mountLayoutDom();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  test('applies the sidebar width', () => {
    updateLayout(buildLayoutData({ sidebarWidth: 255 }));

    const sidebar = document.getElementById('sidebar-container') as HTMLDivElement;
    expect(sidebar.style.width).toBe(`${255 - LAYOUT_MARGIN}px`);
  });

  test('toggles the instant layout class on the root element', () => {
    setInstantLayout(true);
    expect(document.documentElement.classList.contains('layout-instant')).toBe(true);

    updateLayout(buildLayoutData({ sidebarWidth: 320 }));
    setInstantLayout(false);

    expect(document.documentElement.classList.contains('layout-instant')).toBe(false);
    const sidebar = document.getElementById('sidebar-container') as HTMLDivElement;
    expect(sidebar.style.width).toBe(`${320 - LAYOUT_MARGIN}px`);
  });

  test('applies non animated layout changes without transitions', () => {
    const root = document.documentElement;
    const add = vi.spyOn(root.classList, 'add');
    const remove = vi.spyOn(root.classList, 'remove');

    updateLayout(buildLayoutData({ sidebarWidth: 320, animated: false }));

    expect(add).toHaveBeenCalledWith('layout-instant');
    expect(remove).toHaveBeenCalledWith('layout-instant');
    expect(root.classList.contains('layout-instant')).toBe(false);
  });

  test('keeps transitions for animated layout changes', () => {
    const add = vi.spyOn(document.documentElement.classList, 'add');

    updateLayout(buildLayoutData({ sidebarCollapsed: true, sidebarWidth: 40, animated: true }));

    expect(add).not.toHaveBeenCalledWith('layout-instant');
  });

  test('does not end an instant layout started by someone else', () => {
    setInstantLayout(true);

    updateLayout(buildLayoutData({ sidebarWidth: 320, animated: false }));

    expect(document.documentElement.classList.contains('layout-instant')).toBe(true);
    setInstantLayout(false);
  });

  test('shows the sidebar resizer only when the sidebar is expanded', () => {
    const resizer = document.getElementById('sidebar-resizer') as HTMLDivElement;

    updateLayout(buildLayoutData());
    expect(resizer.classList.contains('hidden')).toBe(false);

    updateLayout(buildLayoutData({ sidebarCollapsed: true, sidebarWidth: 40 }));
    expect(resizer.classList.contains('hidden')).toBe(true);

    updateLayout(buildLayoutData({ areaMaximized: true }));
    expect(resizer.classList.contains('hidden')).toBe(true);
  });

  test('positions the selected tab overlay from the reported bounds', () => {
    updateLayout(buildLayoutData());

    const overlay = document.getElementById('tab-container-selected') as HTMLDivElement;
    expect(overlay.classList.contains('hidden')).toBe(false);
    expect(overlay.style.left).toBe(`${100 - BORDER_WIDTH}px`);
    expect(overlay.style.top).toBe(`${50 - BORDER_WIDTH}px`);
    expect(overlay.style.width).toBe(`${800 + BORDER_WIDTH * 2}px`);
    expect(overlay.style.height).toBe(`${600 + BORDER_WIDTH * 2}px`);
    expect(overlay.style.borderColor).toBe('rgb(255, 0, 0)');
    expect(overlay.style.opacity).toBe('1');
  });

  test('hides the overlay when there is no selected tab', () => {
    updateLayout(buildLayoutData({ selectedTabBounds: null, selectedTabPartitionColor: null }));

    const overlay = document.getElementById('tab-container-selected') as HTMLDivElement;
    expect(overlay.classList.contains('hidden')).toBe(true);
  });

  test('fades the overlay out and restores it after the animation duration', () => {
    const data = buildLayoutData({ animated: true });

    updateLayout(data);

    const overlay = document.getElementById('tab-container-selected') as HTMLDivElement;
    expect(overlay.style.opacity).toBe('0');

    vi.advanceTimersByTime(LAYOUT_ANIMATION_DURATION);

    expect(overlay.style.opacity).toBe('1');
    expect(overlay.style.left).toBe(`${100 - BORDER_WIDTH}px`);
    expect(overlay.style.width).toBe(`${800 + BORDER_WIDTH * 2}px`);
  });

  test('a non animated update restores the overlay immediately', () => {
    const overlay = document.getElementById('tab-container-selected') as HTMLDivElement;

    updateLayout(buildLayoutData({ animated: true }));
    expect(overlay.style.opacity).toBe('0');

    updateLayout(buildLayoutData({ animated: false }));
    expect(overlay.style.opacity).toBe('1');
  });

  test('a pending animation does not overwrite a later non animated update', () => {
    updateLayout(buildLayoutData({ animated: true }));

    const later = buildLayoutData({
      animated: false,
      selectedTabBounds: { x: 200, y: 60, width: 400, height: 300 },
    });
    updateLayout(later);

    // The stale timer must not restore the previous bounds.
    vi.advanceTimersByTime(LAYOUT_ANIMATION_DURATION * 2);

    const overlay = document.getElementById('tab-container-selected') as HTMLDivElement;
    expect(overlay.style.left).toBe(`${200 - BORDER_WIDTH}px`);
    expect(overlay.style.width).toBe(`${400 + BORDER_WIDTH * 2}px`);
  });

  test('toggles the collapsed class on the sidebar', () => {
    const sidebar = document.getElementById('sidebar-container') as HTMLDivElement;

    updateLayout(buildLayoutData({ sidebarCollapsed: true }));
    expect(sidebar.classList.contains('collapsed')).toBe(true);

    updateLayout(buildLayoutData({ sidebarCollapsed: false }));
    expect(sidebar.classList.contains('collapsed')).toBe(false);
  });

  test('hides the sidebar and url bar when the area is maximized', () => {
    const sidebar = document.getElementById('sidebar-container') as HTMLDivElement;
    const urlContainer = document.getElementById('url-container') as HTMLDivElement;

    updateLayout(buildLayoutData({ areaMaximized: true }));
    expect(sidebar.classList.contains('hidden')).toBe(true);
    expect(urlContainer.classList.contains('hidden')).toBe(true);

    updateLayout(buildLayoutData({ areaMaximized: false }));
    expect(sidebar.classList.contains('hidden')).toBe(false);
    expect(urlContainer.classList.contains('hidden')).toBe(false);
  });
});

describe('applyTheme', () => {
  const baseTheme = { primary: '#2f58cf', secondary: '#253a91', degrees: 160 };
  const chrome = {
    extensionId: 'abc',
    name: 'Spring Flowers',
    frameColor: 'rgb(66, 116, 201)',
    backgroundImage: 'awesomeb://chrome-theme/abc/bg.png?v=1',
    backgroundPosition: 'center bottom',
  };

  beforeEach(() => {
    document.body.innerHTML = '<div id="main-container"></div>';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  function mainStyle() {
    return (document.getElementById('main-container') as HTMLDivElement).getAttribute('style');
  }

  test('shades the sidebar area with the theme shade color', () => {
    applyTheme({ ...baseTheme, chrome: { ...chrome, shadeColor: 'rgb(64, 64, 64)' } });
    expect(mainStyle()).toContain('color-mix(in srgb, rgb(64, 64, 64) 60%, transparent)');
    expect(mainStyle()).toContain('var(--sidebar-width, 250px)');
    expect(mainStyle()).toContain('awesomeb://chrome-theme/abc/bg.png?v=1');
  });

  test('falls back to black when the theme has no dark shade color', () => {
    applyTheme({ ...baseTheme, chrome });
    expect(mainStyle()).toContain('color-mix(in srgb, rgb(0, 0, 0) 60%, transparent)');
  });

  test('keeps the sidebar shade for themes without images', () => {
    applyTheme({
      ...baseTheme,
      chrome: { extensionId: 'abc', name: 'White', frameColor: 'rgb(255, 255, 255)' },
    });
    expect(mainStyle()).toContain('background-color: rgb(255, 255, 255)');
    expect(mainStyle()).toContain('color-mix(in srgb, rgb(0, 0, 0) 60%, transparent)');
  });

  test('uses the desktop gradient without a Chrome theme', () => {
    applyTheme(baseTheme);
    expect(mainStyle()).toContain('linear-gradient(160deg');
    expect(mainStyle()).not.toContain('awesomeb://');
  });
});

describe('updateLayout sidebar width variable', () => {
  beforeEach(() => {
    mountLayoutDom();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    document.documentElement.style.removeProperty('--sidebar-width');
  });

  test('exposes the sidebar width as a CSS variable', () => {
    updateLayout(buildLayoutData({ sidebarWidth: 255 }));
    expect(document.documentElement.style.getPropertyValue('--sidebar-width')).toBe('255px');
  });

  test('sets the sidebar width variable to zero when the area is maximized', () => {
    updateLayout(buildLayoutData({ areaMaximized: true }));
    expect(document.documentElement.style.getPropertyValue('--sidebar-width')).toBe('0px');
  });
});
