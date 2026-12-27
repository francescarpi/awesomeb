import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { Menu, ipcMain, type IpcMain, type IpcMainInvokeEvent } from 'electron';
import { Browser, config, partitions, type Window } from '@/core';
import { bookmarksBarMenu } from '@/menu/bookmarks-bar';
import { mainMenu } from '@/menu/main';
import { setupBookmarksIPC } from './ipc';
import { initI18n } from '~/i18n';
import { BOOKMARKS_BAR_HEIGHT, LAYOUT_MARGIN } from '~/constants';
import { BOOKMARKS_BAR_ID, OTHER_BOOKMARKS_ID, type IBookmark } from '~/types';

type Handler = (event: IpcMainInvokeEvent, args: Record<string, unknown>) => Promise<unknown>;
type TemplateItem = {
  label?: string;
  type?: string;
  checked?: boolean;
  enabled?: boolean;
  submenu?: TemplateItem[];
  click?: () => void;
};

const url = (id: string): IBookmark => ({
  id,
  type: 'url',
  title: id,
  url: `https://${id}.com/`,
  dateAdded: 1,
});
const folder = (id: string, children: IBookmark[]): IBookmark => ({
  id,
  type: 'folder',
  title: id,
  children,
  dateAdded: 1,
});

const pageEvent = {
  sender: {
    id: 1,
    get session() {
      return partitions.internal.ses;
    },
  },
} as unknown as IpcMainInvokeEvent;

describe('Bookmarks bar', () => {
  let browser: Browser;
  let window: Window;
  const handlers = new Map<string, Handler>();

  beforeAll(initI18n);

  beforeEach(() => {
    config.set('bookmarksBarVisible', false);
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1, { withDesktops: true });
    vi.spyOn(window.bw, 'getBounds').mockReturnValue({ x: 0, y: 0, width: 1200, height: 800 });
    vi.spyOn(Menu, 'buildFromTemplate').mockImplementation((template) => template as never);
    vi.spyOn(ipcMain, 'handle').mockImplementation((channel: string, fn: Handler) => {
      handlers.set(channel, fn);
    });
    vi.spyOn(ipcMain, 'on').mockImplementation(((channel: string, fn: Handler): IpcMain => {
      handlers.set(channel, fn);
      return ipcMain;
    }) as never);
    setupBookmarksIPC(browser);
    browser.bookmarks.update([
      folder(BOOKMARKS_BAR_ID, [url('a'), folder('f', [url('b')]), folder('empty', []), url('c')]),
      folder(OTHER_BOOKMARKS_ID, [url('other')]),
    ]);
  });

  afterEach(() => {
    browser.bookmarks.update([]);
    config.set('bookmarksBarVisible', false);
    vi.restoreAllMocks();
  });

  async function menuItem(): Promise<TemplateItem> {
    const template = (await mainMenu(browser, false)) as unknown as TemplateItem[];
    return template.flatMap((item) => item.submenu ?? []).find((i) => i.type === 'checkbox')!;
  }

  test('reserves its height above the tabs only while it is visible', () => {
    const hidden = window.tabsArea;
    browser.toggleBookmarksBar();
    const visible = window.tabsArea;

    expect(visible.y - hidden.y).toBe(BOOKMARKS_BAR_HEIGHT + LAYOUT_MARGIN);
    expect(hidden.height - visible.height).toBe(BOOKMARKS_BAR_HEIGHT + LAYOUT_MARGIN);

    browser.toggleBookmarksBar();
    expect(window.tabsArea).toEqual(hidden);
  });

  test('does not take up space while the area is maximized', () => {
    browser.toggleBookmarksBar();
    window.toggleMaximizeArea(window);

    expect(window.bookmarksBarVisible).toBe(false);
    expect(window.tabsArea.y).toBe(LAYOUT_MARGIN);
  });

  test('updates the layout of every window', () => {
    const second = browser.createWindow(2, { withDesktops: true });
    const emit = vi.spyOn(browser.eventsChannel, 'emit');

    browser.toggleBookmarksBar();

    const updated = emit.mock.calls
      .filter(([name]) => name === 'window:layout-did-change')
      .map(([, win]) => win);
    expect(updated).toEqual([window, second]);
  });

  test('the menu option is checked while the bar is visible and toggles it', async () => {
    const before = await menuItem();
    expect(before.checked).toBe(false);

    before.click!();

    expect(config.getProperty('bookmarksBarVisible')).toBe(true);
    expect((await menuItem()).checked).toBe(true);
  });

  test('sends its items when the bookmarks change, only while it is visible', () => {
    const send = vi.spyOn(window, 'sendMessage');
    const sent = () => send.mock.calls.filter(([name]) => name === 'bookmarks:refresh-bar');

    browser.bookmarks.add(BOOKMARKS_BAR_ID, null, [{ title: 'd', url: 'https://d.com/' }]);
    expect(sent()).toHaveLength(0);

    browser.toggleBookmarksBar();
    browser.bookmarks.add(BOOKMARKS_BAR_ID, null, [{ title: 'e', url: 'https://e.com/' }]);

    const items = sent().at(-1)![1] as { title: string }[];
    expect(items.map((item) => item.title)).toEqual(['a', 'f', 'empty', 'c', 'd', 'e']);
  });

  test('only internal pages can read the items', async () => {
    const read = handlers.get('bookmarks:get-bar')!;
    const website = { sender: { id: 2, session: {} } } as unknown as IpcMainInvokeEvent;

    expect(await read(pageEvent, { winId: 1 })).toHaveLength(4);
    expect(await read(website, { winId: 1 })).toBeUndefined();
  });

  test('opens a bookmark in a new tab, or in the current one on request', async () => {
    const open = vi.spyOn(browser, 'openURL').mockResolvedValue(null);
    const handler = handlers.get('bookmarks:open-from-bar')!;

    await handler(pageEvent, { winId: 1, bookmarkId: 'a', currentTab: false });
    await handler(pageEvent, { winId: 1, bookmarkId: 'a', currentTab: true });
    await handler(pageEvent, { winId: 1, bookmarkId: 'f', currentTab: false });

    expect(open.mock.calls).toEqual([
      ['https://a.com/', { selectTab: true, targetId: 'window-1' }],
      ['https://a.com/', { selectTab: true, targetId: 'current-tab' }],
    ]);
  });

  test('builds the menu of a folder, of an empty folder and of the hidden items', async () => {
    const labels = async (params: { folderId?: string; fromIndex?: number }) =>
      ((await bookmarksBarMenu(browser, window, params)) as unknown as TemplateItem[]).map(
        (item) => [item.label, item.enabled !== false],
      );

    expect(await labels({ folderId: 'f' })).toEqual([['b', true]]);
    expect(await labels({ folderId: 'empty' })).toEqual([['This folder is empty', false]]);
    expect(await labels({ fromIndex: 2 })).toEqual([
      ['empty', true],
      ['c', true],
    ]);
  });
});
