import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { Menu } from 'electron';
import { Browser, history, partitions } from '@/core';
import { appendHistoryEntry } from '@/core/history/helpers';
import { Session } from '@/core/session/session';
import { SessionTabScheme } from '@/core/session/schemes';
import { isRemoteDebuggingEnabled } from '@/core/automation';
import { tabMenu } from '@/menu/tab';
import { initI18n } from '~/i18n';

vi.mock('@/core/automation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/core/automation')>();
  return { ...actual, isRemoteDebuggingEnabled: vi.fn(() => false) };
});

const PINNED = 'https://example.com/inbox';

describe('pinned URL', () => {
  let browser: Browser;

  beforeAll(async () => {
    await initI18n();
  });

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    browser.createWindow(1, { withDesktops: true });
    vi.mocked(isRemoteDebuggingEnabled).mockReturnValue(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function openTab(url = 'https://example.com/other') {
    return (await browser.openURL(url))!;
  }

  describe('resuming', () => {
    const saved = {
      index: 1,
      entries: [
        { url: 'https://example.com/a', title: 'A' },
        { url: 'https://example.com/b', title: 'B' },
        { url: 'https://example.com/c', title: 'C' },
      ],
    };

    test('opens the pinned URL on top of the saved history', async () => {
      const { tab } = await openTab();
      tab.setPinnedUrl(PINNED);
      vi.spyOn(history, 'get').mockReturnValue(saved);
      const restore = vi.spyOn(tab.webContents.navigationHistory, 'restore');

      await tab.loadHistoryOrURL();

      expect(restore).toHaveBeenCalledWith({
        index: 2,
        entries: [saved.entries[0], saved.entries[1], { url: PINNED, title: '' }],
      });
      expect(tab.url).toBe(PINNED);
    });

    test('restores the saved history untouched without a pinned URL', async () => {
      const { tab } = await openTab();
      vi.spyOn(history, 'get').mockReturnValue(saved);
      const restore = vi.spyOn(tab.webContents.navigationHistory, 'restore');

      await tab.loadHistoryOrURL();

      expect(restore).toHaveBeenCalledWith(saved);
    });

    test('loads the pinned URL when there is no saved history', async () => {
      const { tab } = await openTab();
      tab.setPinnedUrl(PINNED);
      vi.spyOn(history, 'get').mockReturnValue(null);
      const loadURL = vi.spyOn(tab, 'loadURL');

      await tab.loadHistoryOrURL();

      expect(loadURL).toHaveBeenCalledWith(PINNED);
    });

    test('with remote debugging, navigates the live webContents to the pinned URL', async () => {
      vi.mocked(isRemoteDebuggingEnabled).mockReturnValue(true);
      const { window, tab } = await openTab();
      tab.setPinnedUrl(PINNED);
      vi.spyOn(tab.webContents.navigationHistory, 'getAllEntries').mockReturnValue([
        { url: 'https://example.com/other', title: '' },
      ]);
      vi.spyOn(tab.webContents, 'getURL').mockReturnValue('https://example.com/other');
      const loadURL = vi.spyOn(tab, 'loadURL');

      await window.suspendTab(tab.id);
      tab.resume();
      await tab.loadHistoryOrURL();

      expect(loadURL).toHaveBeenCalledWith(PINNED);
    });

    test('with remote debugging, does not reload when already at the pinned URL', async () => {
      vi.mocked(isRemoteDebuggingEnabled).mockReturnValue(true);
      const { tab } = await openTab();
      tab.setPinnedUrl(PINNED);
      vi.spyOn(tab.webContents.navigationHistory, 'getAllEntries').mockReturnValue([
        { url: PINNED, title: '' },
      ]);
      vi.spyOn(tab.webContents, 'getURL').mockReturnValue(PINNED);
      const loadURL = vi.spyOn(tab, 'loadURL');

      await tab.loadHistoryOrURL();

      expect(loadURL).not.toHaveBeenCalled();
    });
  });

  test('appendHistoryEntry keeps the history when its active entry is already the URL', () => {
    const current = { index: 0, entries: [{ url: PINNED, title: 'Inbox', pageState: 'state' }] };
    expect(appendHistoryEntry(current, PINNED)).toBe(current);
  });

  describe('commands', () => {
    test('pin-current-url pins the URL of the tab', async () => {
      const { window, tab } = await openTab(PINNED);
      await browser.performCommand(window, 'pin-current-url', { tabId: tab.id });
      expect(tab.pinnedUrl).toBe(PINNED);
    });

    test('edit-pinned-url normalizes the URL', async () => {
      const { window, tab } = await openTab();
      await browser.performCommand(window, 'edit-pinned-url', {
        tabId: tab.id,
        url: 'example.com/inbox',
      });
      expect(tab.pinnedUrl).toBe(PINNED);
    });

    test('edit-pinned-url keeps the pinned URL when the new one is invalid', async () => {
      const { window, tab } = await openTab();
      tab.setPinnedUrl(PINNED);
      await browser.performCommand(window, 'edit-pinned-url', {
        tabId: tab.id,
        url: 'javascript:alert(1)',
      });
      expect(tab.pinnedUrl).toBe(PINNED);
    });

    test('edit-pinned-url removes the pinned URL when empty', async () => {
      const { window, tab } = await openTab();
      tab.setPinnedUrl(PINNED);
      await browser.performCommand(window, 'edit-pinned-url', { tabId: tab.id, url: ' ' });
      expect(tab.pinnedUrl).toBeNull();
    });
  });

  test('is stored in the session and optional in older ones', async () => {
    const { tab } = await openTab();
    tab.setPinnedUrl(PINNED);

    const data = new Session(browser).sessionToStore();
    const { pinnedUrl, ...legacy } = data[0].desktops[0].tabContainers[0].tabs[0];

    expect(pinnedUrl).toBe(PINNED);
    expect(SessionTabScheme.parse(legacy).pinnedUrl).toBeUndefined();
  });

  test('is kept when the tab changes profile', async () => {
    const { tab } = await openTab();
    tab.setPinnedUrl(PINNED);
    const result = await browser.replaceTab(tab.id, partitions.private.id);
    expect(result!.tab.pinnedUrl).toBe(PINNED);
  });

  test('the context menu enables each action according to the pinned URL', async () => {
    const tabInfo = await openTab(PINNED);
    const build = vi.spyOn(Menu, 'buildFromTemplate').mockReturnValue({} as never);
    const enabledItems = () => {
      build.mockClear();
      tabMenu(browser, tabInfo);
      const item = build.mock.calls[0][0].find((i) => i.label === 'Pinned URL')!;
      return (item.submenu as { enabled?: boolean }[]).map((i) => i.enabled ?? true);
    };

    expect(enabledItems()).toEqual([true, true, false]);
    tabInfo.tab.setPinnedUrl(PINNED);
    expect(enabledItems()).toEqual([false, true, true]);
  });
});
