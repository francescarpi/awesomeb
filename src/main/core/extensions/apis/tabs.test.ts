import { beforeEach, describe, expect, test, vi } from 'vitest';
import { Browser, partitions, Window } from '@/core';
import { initI18n } from '~/i18n';
import type { IExtension } from '~/types';
import { buildTabURL, ChromeTabs } from './tabs';
import { ChromeTabGroups } from './tab-groups';
import { ChromeTabEvents } from './tab-events';
import { ChromeEvents } from './events';

describe('buildTabURL', () => {
  const extensionId = 'test-extension';

  test('preserves absolute external URLs', () => {
    expect(buildTabURL(extensionId, 'https://github.com/example/repo')).toBe(
      'https://github.com/example/repo',
    );
  });

  test('resolves extension-relative URLs and keeps fragments after the query', () => {
    expect(buildTabURL(extensionId, 'pages/options.html#advanced')).toBe(
      'chrome-extension://test-extension/pages/options.html#advanced',
    );
  });

  test('preserves existing query parameters', () => {
    expect(buildTabURL(extensionId, 'https://example.com/?existing=value#section')).toBe(
      'https://example.com/?existing=value#section',
    );
  });

  test('rejects unsupported schemes', () => {
    expect(buildTabURL(extensionId, 'javascript:alert(1)')).toBeNull();
  });
});

describe('ChromeTabs', () => {
  const extension = {
    id: 'abcdefghijklmnopabcdefghijklmnop',
    enabled: true,
    manifest: { permissions: ['tabs', 'tabGroups'] },
  } as unknown as IExtension;
  let browser: Browser;
  let window: Window;
  let groups: ChromeTabGroups;
  let tabs: ChromeTabs;

  const open = async (name: string, windowId?: number) => {
    const tab = await tabs.create(window, extension, {
      url: `https://${name}.com/`,
      active: false,
      windowId,
    });
    return tab.id!;
  };
  const order = async (query = {}) =>
    (await tabs.query(window, extension, query)).map((tab) => tab.id);

  beforeEach(async () => {
    await initI18n();
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1, { withDesktops: true });
    groups = new ChromeTabGroups(browser);
    tabs = new ChromeTabs(browser, groups);
  });

  test('returns the created tab', async () => {
    const tab = await tabs.create(window, extension, { url: 'https://a.com/', active: false });
    expect(tab).toMatchObject({ url: 'https://a.com/', windowId: 1, groupId: -1, index: 0 });
  });

  test('leaves out closed tabs', async () => {
    const [a, b] = [await open('a'), await open('b')];
    await tabs.remove(window, extension, a);

    expect(await order()).toEqual([b]);
    await expect(tabs.get(window, extension, a)).rejects.toThrow(`No tab with id: ${a}.`);
  });

  test('reports the window of each tab and filters by it', async () => {
    const other = browser.createWindow(2, { withDesktops: true });
    const [a, b] = [await open('a', 1), await open('b', other.id)];

    const all = await tabs.query(window, extension, {});
    expect(all.map((tab) => [tab.id, tab.windowId, tab.index])).toEqual([
      [a, 1, 0],
      [b, 2, 0],
    ]);
    expect(await order({ windowId: 2 })).toEqual([b]);
  });

  test('moves tabs by index', async () => {
    const ids = [await open('a'), await open('b'), await open('c')].sort(
      (x, y) =>
        window.tabs.findIndex((t) => t.tab.id === x) - window.tabs.findIndex((t) => t.tab.id === y),
    );
    await tabs.move(window, extension, ids[2], { index: 0 });
    expect(await order()).toEqual([ids[2], ids[0], ids[1]]);

    await tabs.move(window, extension, ids[2], { index: -1 });
    expect(await order()).toEqual(ids);
  });

  test('groups tabs in a named desktop and frees it afterwards', async () => {
    const [a, b] = [await open('a'), await open('b')];
    const groupId = await tabs.group(window, extension, { tabIds: [a] });
    await groups.update(window, extension, groupId, { title: 'Work' });
    await tabs.group(window, extension, { tabIds: [b], groupId });

    expect((await order({ groupId })).sort()).toEqual([a, b].sort());
    expect(await groups.query(window, extension, {})).toMatchObject([
      { id: groupId, title: 'Work' },
    ]);

    await tabs.ungroup(window, extension, [a, b]);
    expect(await groups.query(window, extension, {})).toEqual([]);
    expect(window.desktops.every((desktop) => desktop.longName === null)).toBe(true);
    await expect(groups.get(window, extension, groupId)).rejects.toThrow('No group with id');
  });

  test('keeps the name of a desktop the user named', async () => {
    const a = await open('a');
    window.selectedDesktop.setName('H', 'Home');
    await tabs.remove(window, extension, a);

    expect(window.selectedDesktop.longName).toBe('Home');
  });

  test('emits an event for each layout change', async () => {
    const events = new ChromeEvents(browser);
    const emit = vi.spyOn(events, 'emit').mockReturnValue();
    const removed = vi.fn();
    const watcher = new ChromeTabEvents(browser, groups, events, removed);
    const flush = () => {
      emit.mockClear();
      watcher.flush();
      return emit.mock.calls.map(([name]) => name);
    };

    watcher.prime();
    const a = await open('a');
    expect(flush()).toEqual(['tabs.onCreated']);
    await tabs.group(window, extension, { tabIds: [a] });
    expect(flush()).toEqual(['tabGroups.onCreated', 'tabs.onUpdated']);
    await tabs.remove(window, extension, a);
    expect(flush()).toEqual(['tabGroups.onRemoved', 'tabs.onRemoved']);
    expect(removed).toHaveBeenCalledWith(a);
    expect(flush()).toEqual([]);
  });
});
