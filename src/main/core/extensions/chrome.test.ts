import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Browser, Window } from '@/core';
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
