import { expect, test, describe, beforeEach, afterEach, vi } from 'vitest';
import { Browser, partitions } from '@/core';
import { findOpenTabsAsChildContainer, registerTabEvents } from './events';
import type { Tab } from './tab';

describe('findOpenTabsAsChildContainer', () => {
  let browser: Browser;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    browser.createWindow(1, { withDesktops: true });
  });

  test('returns undefined when tabData is null', () => {
    expect(findOpenTabsAsChildContainer(null)).toBeUndefined();
  });

  test('top-level tab without the flag returns undefined', async () => {
    const parent = await browser.openURL('http://parent.com');
    expect(findOpenTabsAsChildContainer(parent)).toBeUndefined();
  });

  test('top-level tab with the flag returns its own container', async () => {
    const parent = await browser.openURL('http://parent.com');
    parent!.tab.setOpenTabsAsChild(true);

    expect(findOpenTabsAsChildContainer(parent)).toBe(parent!.tabContainer);
  });

  test('child tab whose root ancestor has the flag returns the root container', async () => {
    const parent = await browser.openURL('http://parent.com');
    parent!.tab.setOpenTabsAsChild(true);

    const child = await browser.openURL('http://child.com', {
      parentTabContainer: parent!.tabContainer,
    });

    expect(findOpenTabsAsChildContainer(child)).toBe(parent!.tabContainer);
  });

  test('child tab whose root ancestor does NOT have the flag returns undefined', async () => {
    const parent = await browser.openURL('http://parent.com');

    const child = await browser.openURL('http://child.com', {
      parentTabContainer: parent!.tabContainer,
    });

    expect(findOpenTabsAsChildContainer(child)).toBeUndefined();
  });

  test('deeply nested tab climbs to the root ancestor with the flag', async () => {
    const root = await browser.openURL('http://root.com');
    root!.tab.setOpenTabsAsChild(true);

    const mid = await browser.openURL('http://mid.com', {
      parentTabContainer: root!.tabContainer,
    });
    const leaf = await browser.openURL('http://leaf.com', {
      parentTabContainer: mid!.tabContainer,
    });

    expect(findOpenTabsAsChildContainer(leaf)).toBe(root!.tabContainer);
  });
});

describe('page-favicon-updated handler', () => {
  let browser: Browser;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function emitFaviconUpdated(isPrivate: boolean) {
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const tab = {
      id: 7,
      url: 'https://example.com/page',
      eventsRegistered: false,
      partition: { private: isPrivate },
      webContents: {
        on: (event: string, handler: (...args: unknown[]) => unknown) => {
          handlers.set(event, handler);
        },
        setWindowOpenHandler: () => {},
      },
      setFavicon: vi.fn(() => false),
    } as unknown as Tab;
    const parseSpy = vi.spyOn(browser.favicons, 'parseFavicon').mockResolvedValue(null);

    registerTabEvents(browser, tab);
    await handlers.get('page-favicon-updated')!({}, ['https://example.com/favicon.ico']);

    return parseSpy;
  }

  test('does not persist favicons of a private-partition tab', async () => {
    const parseSpy = await emitFaviconUpdated(true);

    expect(parseSpy).toHaveBeenCalledWith(
      7,
      'https://example.com/favicon.ico',
      'https://example.com/page',
      { persist: false, canFetch: expect.any(Function) },
    );
  });

  test('persists favicons of a normal tab', async () => {
    const parseSpy = await emitFaviconUpdated(false);

    expect(parseSpy).toHaveBeenCalledWith(
      7,
      'https://example.com/favicon.ico',
      'https://example.com/page',
      { persist: true, canFetch: expect.any(Function) },
    );
  });
});

describe('internal tab navigation guard', () => {
  let browser: Browser;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function registerFakeTab(
    isInternal: boolean,
    guardNavigation = vi.fn(() => false),
    stop = vi.fn(),
  ) {
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    let windowOpenHandler: ((details: unknown) => unknown) | null = null;
    const tab = {
      id: 9,
      isInternal,
      eventsRegistered: false,
      partition: { private: false },
      guardNavigation,
      webContents: {
        stop,
        on: (event: string, handler: (...args: unknown[]) => unknown) => {
          handlers.set(event, handler);
        },
        setWindowOpenHandler: (handler: (details: unknown) => unknown) => {
          windowOpenHandler = handler;
        },
      },
    } as unknown as Tab;
    const openSpy = vi.spyOn(browser, 'openURL').mockResolvedValue(null);

    registerTabEvents(browser, tab);

    return { handlers, openSpy, windowOpen: (details: unknown) => windowOpenHandler!(details) };
  }

  test('blocks will-navigate from an internal tab to an external site', () => {
    const { handlers, openSpy } = registerFakeTab(true);
    const event = { preventDefault: vi.fn() };

    handlers.get('will-navigate')!(event, 'https://evil.com/');

    expect(event.preventDefault).toHaveBeenCalled();
    expect(openSpy).toHaveBeenCalledWith('https://evil.com/', { selectTab: true });
  });

  test('allows will-navigate between internal pages', () => {
    const { handlers, openSpy } = registerFakeTab(true);
    const event = { preventDefault: vi.fn() };

    handlers.get('will-navigate')!(event, 'awesomeb://settings/');

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(openSpy).not.toHaveBeenCalled();
  });

  test('does not interfere with navigations of regular tabs', () => {
    const { handlers, openSpy } = registerFakeTab(false);
    const event = { preventDefault: vi.fn() };

    handlers.get('will-navigate')!(event, 'https://example.com/');

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(openSpy).not.toHaveBeenCalled();
  });

  test('cancels will-navigate when safe browsing flags the URL', () => {
    const guard = vi.fn(() => true);
    const { handlers } = registerFakeTab(false, guard);
    const event = { preventDefault: vi.fn() };

    handlers.get('will-navigate')!(event, 'https://phish.example/');

    expect(guard).toHaveBeenCalledWith('https://phish.example/');
    expect(event.preventDefault).toHaveBeenCalled();
  });

  test('cancels a main-frame redirect when safe browsing flags the URL', () => {
    const guard = vi.fn(() => true);
    const { handlers } = registerFakeTab(false, guard);
    const event = { preventDefault: vi.fn() };

    handlers.get('will-redirect')!(event, 'https://phish.example/', false, true);

    expect(event.preventDefault).toHaveBeenCalled();
  });

  test('stops a main-frame history navigation that safe browsing flags', () => {
    const guard = vi.fn(() => true);
    const stop = vi.fn();
    const { handlers } = registerFakeTab(false, guard, stop);

    handlers.get('did-start-navigation')!({
      url: 'https://phish.example/',
      isMainFrame: true,
      isSameDocument: false,
    });

    expect(guard).toHaveBeenCalledWith('https://phish.example/');
    expect(stop).toHaveBeenCalled();
  });

  test('ignores subframe and same-document navigations in did-start-navigation', () => {
    const guard = vi.fn(() => true);
    const stop = vi.fn();
    const { handlers } = registerFakeTab(false, guard, stop);

    handlers.get('did-start-navigation')!({
      url: 'https://a/',
      isMainFrame: false,
      isSameDocument: false,
    });
    handlers.get('did-start-navigation')!({
      url: 'https://a/#x',
      isMainFrame: true,
      isSameDocument: true,
    });

    expect(guard).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
  });

  test('blocks a main-frame redirect of an internal tab to an external site', () => {
    const { handlers, openSpy } = registerFakeTab(true);
    const event = { preventDefault: vi.fn() };

    handlers.get('will-redirect')!(event, 'https://evil.com/', false, true);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(openSpy).toHaveBeenCalledWith('https://evil.com/', { selectTab: true });
  });

  test('ignores subframe redirects', () => {
    const { handlers, openSpy } = registerFakeTab(true);
    const event = { preventDefault: vi.fn() };

    handlers.get('will-redirect')!(event, 'https://evil.com/', false, false);

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(openSpy).not.toHaveBeenCalled();
  });

  test('window.open from an internal tab is denied and opened as a regular tab', () => {
    const { windowOpen, openSpy } = registerFakeTab(true);

    const result = windowOpen({
      url: 'https://evil.com/',
      disposition: 'new-window',
      features: 'width=400,height=400',
    });

    expect(result).toEqual({ action: 'deny' });
    expect(openSpy).toHaveBeenCalledWith('https://evil.com/', {
      selectTab: true,
      parentTabContainer: undefined,
    });
  });
});

describe('internal tab URL loading', () => {
  let browser: Browser;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    browser.createWindow(1, { withDesktops: true });
  });

  test('opening an external URL in the current internal tab opens a regular tab instead', async () => {
    const internal = await browser.openURL('awesomeb://settings/', { selectTab: true });
    expect(internal!.tab.isInternal).toBe(true);

    const result = await browser.openURL('https://example.com/', {
      targetId: 'current-tab',
      selectTab: true,
    });

    expect(result!.tab.id).not.toBe(internal!.tab.id);
    expect(result!.tab.isInternal).toBe(false);
    expect(internal!.tab.url).toBe('awesomeb://settings/');
  });

  test('an internal tab refuses to load an external URL', async () => {
    const internal = await browser.openURL('awesomeb://settings/', { selectTab: true });

    await internal!.tab.loadURL('https://example.com/');

    expect(internal!.tab.url).toBe('awesomeb://settings/');
  });
});
