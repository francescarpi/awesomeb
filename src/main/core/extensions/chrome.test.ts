import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { dialog } from 'electron';
import { Browser, partitions, Window } from '@/core';
import type { IExtension, IWinDesConTab } from '~/types';
import { Chrome } from './chrome';

const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';

function createExtension(permissions: string[] = [], hostPermissions: string[] = []): IExtension {
  return {
    id: EXTENSION_ID,
    manifest: {
      manifest_version: 3,
      name: 'Test',
      version: '1.0.0',
      permissions,
      host_permissions: hostPermissions,
    },
    manifestPath: '/tmp/test-extension',
    enabled: true,
    source: 'unpacked',
  };
}

function createTab(isPrivate: boolean) {
  const cookiesGet = vi.fn().mockResolvedValue([{ name: 'sid', value: 'secret', domain: 'a.com' }]);
  const tabData = {
    tab: {
      url: 'https://a.com/',
      partition: { private: isPrivate },
      webContents: { session: { cookies: { get: cookiesGet } } },
    },
  } as unknown as IWinDesConTab;
  return { tabData, cookiesGet };
}

describe('Chrome.dispatch', () => {
  let browser: Browser;
  let chrome: Chrome;
  let window: Window;

  beforeEach(() => {
    browser = new Browser();
    chrome = new Chrome(browser);
    window = { id: 1, tabs: [] } as unknown as Window;
    vi.spyOn(browser.extensions, 'getExtension').mockReturnValue(createExtension());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test.each([
    'constructor.assign',
    'constructor.freeze',
    '__proto__.hasOwnProperty',
    'tabs.constructor',
    'bookmarks.notifyChanged',
    'tabGroups.allocate',
  ])('refuses %s instead of reaching a built-in', async (action) => {
    const assign = vi.spyOn(Object, 'assign');
    const freeze = vi.spyOn(Object, 'freeze');

    const result = await chrome.dispatch(window, EXTENSION_ID, action, { 0: { id: 999 } });

    expect(result).toBeUndefined();
    expect(assign).not.toHaveBeenCalledWith(window, expect.anything(), expect.anything());
    expect(freeze).not.toHaveBeenCalledWith(window);
    expect(window.id).toBe(1);
    expect(Object.isFrozen(window)).toBe(false);
  });

  test('dispatches a method the API declares', async () => {
    const result = await chrome.dispatch(window, EXTENSION_ID, 'permissions.contains', {
      0: { permissions: [] },
    });

    expect(result).toBe(true);
  });

  test('does not grant permissions the extension never declared', async () => {
    const result = await chrome.dispatch(window, EXTENSION_ID, 'permissions.request', {
      0: { permissions: ['history'], origins: ['<all_urls>'] },
    });

    expect(result).toBe(false);
  });
});

describe('Chrome.dispatch permissions', () => {
  let browser: Browser;
  let chrome: Chrome;

  beforeEach(() => {
    partitions.init();
    browser = new Browser();
    chrome = new Chrome(browser);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function optionalHistory(): IExtension {
    const extension = createExtension();
    extension.manifest.optional_permissions = ['history'];
    return extension;
  }

  test.each(['bookmarks.getTree', 'history.search', 'notifications.getAll', 'tabGroups.query'])(
    'rejects %s without its permission',
    async (action) => {
      vi.spyOn(browser.extensions, 'getExtension').mockReturnValue(createExtension());
      await expect(chrome.dispatch(null, EXTENSION_ID, action, [] as never)).rejects.toThrow(
        'permission',
      );
    },
  );

  test('works without a window for bookmarks but not for tabs', async () => {
    vi.spyOn(browser.extensions, 'getExtension').mockReturnValue(createExtension(['bookmarks']));

    expect(await chrome.dispatch(null, EXTENSION_ID, 'bookmarks.getTree', {})).toHaveLength(1);
    await expect(chrome.dispatch(null, EXTENSION_ID, 'tabs.query', { 0: {} })).rejects.toThrow(
      'No current window.',
    );
  });

  test.each([
    [0, true],
    [1, false],
  ])('asks before granting an optional permission (button %i)', async (response, granted) => {
    vi.spyOn(browser.extensions, 'getExtension').mockReturnValue(optionalHistory());
    vi.spyOn(dialog, 'showMessageBox').mockResolvedValue({ response } as never);
    vi.spyOn(browser.extensions.chrome.events, 'emitTo').mockReturnValue();
    const save = vi.spyOn(browser.extensions, 'setGrantedPermissions').mockReturnValue();

    const result = await chrome.dispatch(null, EXTENSION_ID, 'permissions.request', {
      0: { permissions: ['history'] },
    });

    expect(result).toBe(granted);
    expect(save.mock.calls).toEqual(granted ? [[EXTENSION_ID, ['history']]] : []);
  });

  test('never asks on behalf of a service worker', async () => {
    vi.spyOn(browser.extensions, 'getExtension').mockReturnValue(optionalHistory());
    const ask = vi.spyOn(dialog, 'showMessageBox');

    await expect(
      chrome.dispatch(
        null,
        EXTENSION_ID,
        'permissions.request',
        { 0: { permissions: ['history'] } },
        undefined,
        { worker: true },
      ),
    ).rejects.toThrow('user gesture');
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('cookies.getAll', () => {
  let browser: Browser;
  let chrome: Chrome;

  beforeEach(() => {
    browser = new Browser();
    chrome = new Chrome(browser);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('returns nothing to an extension without the cookies permission', async () => {
    const { tabData, cookiesGet } = createTab(false);
    vi.spyOn(browser.extensions, 'getExtension').mockReturnValue(createExtension(['tabs']));
    const window = { selectedTab: tabData, tabs: [tabData] } as unknown as Window;

    const result = await chrome.dispatch(window, EXTENSION_ID, 'cookies.getAll', { 0: {} });

    expect(result).toEqual([]);
    expect(cookiesGet).not.toHaveBeenCalled();
  });

  test('returns nothing from a private tab', async () => {
    const { tabData, cookiesGet } = createTab(true);
    vi.spyOn(browser.extensions, 'getExtension').mockReturnValue(createExtension(['cookies']));
    const window = { selectedTab: tabData, tabs: [tabData] } as unknown as Window;

    const result = await chrome.dispatch(window, EXTENSION_ID, 'cookies.getAll', { 0: {} });

    expect(result).toEqual([]);
    expect(cookiesGet).not.toHaveBeenCalled();
  });

  test('returns nothing for hosts the extension has no access to', async () => {
    const { tabData } = createTab(false);
    vi.spyOn(browser.extensions, 'getExtension').mockReturnValue(
      createExtension(['cookies'], ['https://b.com/*']),
    );
    const window = { selectedTab: tabData, tabs: [tabData] } as unknown as Window;

    const result = await chrome.dispatch(window, EXTENSION_ID, 'cookies.getAll', { 0: {} });

    expect(result).toEqual([]);
  });

  test('returns the cookies to an extension with the cookies permission', async () => {
    const { tabData } = createTab(false);
    vi.spyOn(browser.extensions, 'getExtension').mockReturnValue(
      createExtension(['cookies'], ['https://*.a.com/*']),
    );
    const window = { selectedTab: tabData, tabs: [tabData] } as unknown as Window;

    const result = (await chrome.dispatch(window, EXTENSION_ID, 'cookies.getAll', {
      0: {},
    })) as chrome.cookies.Cookie[];

    expect(result.map((c) => c.name)).toEqual(['sid']);
  });
});
