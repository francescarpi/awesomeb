import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ElectronBlocker } from '@ghostery/adblocker-electron';
import type { Session } from 'electron';
import { adblocker, Browser, partitions, permissions } from '@/core';
import { LOCAL_NETWORK_PERMISSION } from '@/core/permissions';
import type { IWinDesConTab } from '~/types';
import { setContentBlocker } from './content-blockers';
import { canFetchForPage, installRequestFilter } from './request-filter';

type TResponse = { cancel?: boolean; redirectURL?: string };

describe('Request filter', () => {
  let browser: Browser;
  let tab: IWinDesConTab;
  let session: Session;
  let hosts: Record<string, string[]>;
  let proxy: string;
  let listener: (details: unknown, callback: (response: TResponse) => void) => void;

  beforeEach(async () => {
    vi.spyOn(adblocker, 'enable').mockResolvedValue();
    vi.spyOn(adblocker, 'init').mockResolvedValue();
    vi.spyOn(permissions, 'get').mockReturnValue(null);
    browser = new Browser();
    partitions.init();
    browser.createWindow(1).createDefaultDesktops();
    tab = (await browser.openURL('https://shop.example.com', { selectTab: true }))!;
    vi.spyOn(tab.window.modal, 'open').mockImplementation(() => undefined as never);

    proxy = 'DIRECT';
    hosts = { 'shop.example.com': ['93.184.216.34'] };
    session = {
      webRequest: {
        onBeforeRequest: (_filter: unknown, fn: typeof listener) => {
          listener = fn;
        },
        onHeadersReceived: vi.fn(),
      },
      resolveProxy: async () => proxy,
      resolveHost: async (host: string) => {
        if (!hosts[host]) throw new Error('ERR_NAME_NOT_RESOLVED');
        return { endpoints: hosts[host].map((address) => ({ address, family: 'ipv4' })) };
      },
    } as unknown as Session;
    installRequestFilter(browser, session);
  });

  afterEach(() => {
    tab.tab.cancelPendingRequests();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function request(url: string, details: Record<string, unknown> = {}): Promise<TResponse> {
    return new Promise((resolve) => {
      listener(
        {
          url,
          resourceType: 'xhr',
          initiatorOrigin: 'https://shop.example.com',
          webContentsId: tab.tab.webContentsId,
          ...details,
        },
        resolve,
      );
    });
  }

  const allowed = { cancel: false };
  const blocked = { cancel: true };

  test('lets public requests through without asking', async () => {
    hosts['cdn.example.com'] = ['151.101.1.1'];
    expect(await request('https://cdn.example.com/a.js')).toEqual(allowed);
    expect(await request('https://unknown.example.com/a.js')).toEqual(allowed);
    expect(tab.window.modal.open).not.toHaveBeenCalled();
  });

  test.each([
    ['http://127.0.0.1:8080/', 'xhr'],
    ['http://192.168.1.1/', 'image'],
    ['http://192.168.1.1/', 'subFrame'],
    ['ws://localhost:9229/', 'webSocket'],
    ['http://rebind.example.net/', 'xhr'],
  ])('asks before a website reaches %s (%s)', async (url, resourceType) => {
    hosts['rebind.example.net'] = ['127.0.0.1'];
    const response = request(url, { resourceType });
    await vi.waitFor(() => expect(tab.tab.requestPermission).not.toBeNull());

    const [permission, host, , answer] = tab.tab.requestPermission!;
    expect([permission, host]).toEqual([LOCAL_NETWORK_PERMISSION, 'shop.example.com']);
    answer(true);
    expect(await response).toEqual(allowed);
  });

  test('asks once for simultaneous requests and blocks them all when refused', async () => {
    const add = vi.spyOn(tab.tab, 'addPermissionRequest');
    const responses = ['1', '2', '3'].map((n) => request(`http://192.168.1.${n}/`));
    await vi.waitFor(() => expect(tab.tab.requestPermission).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(add).toHaveBeenCalledTimes(1);
    tab.tab.requestPermission![3](false);
    expect(await Promise.all(responses)).toEqual([blocked, blocked, blocked]);
  });

  test.each([
    [true, allowed],
    [false, blocked],
  ])('uses the stored answer %s', async (stored, expected) => {
    vi.mocked(permissions.get).mockReturnValue(stored);
    expect(await request('http://127.0.0.1/')).toEqual(expected);
    expect(tab.tab.requestPermission).toBeNull();
  });

  test('does not ask for navigations, extensions, internal pages or local pages', async () => {
    const url = 'http://127.0.0.1:3000/';
    expect(await request(url, { resourceType: 'mainFrame' })).toEqual(allowed);
    expect(await request(url, { initiatorOrigin: undefined })).toEqual(allowed);
    for (const initiatorOrigin of [
      'chrome-extension://abc',
      'awesomeb://settings',
      'file://',
      'http://localhost:5173',
    ]) {
      expect(await request(url, { initiatorOrigin })).toEqual(allowed);
    }
    expect(await request('http://10.0.0.2/', { initiatorOrigin: 'http://10.0.0.1' })).toEqual(
      allowed,
    );
  });

  test('asks when a local device reaches this computer', async () => {
    void request('http://127.0.0.1/', { initiatorOrigin: 'http://192.168.1.1' });
    await vi.waitFor(() => expect(tab.tab.requestPermission?.[1]).toBe('http://192.168.1.1'));
  });

  test('trusts a page served from this computer under a public name', async () => {
    hosts['dev.example.com'] = ['127.0.0.1'];
    await request('https://dev.example.com/', { resourceType: 'mainFrame' });
    expect(
      await request('http://127.0.0.1/', { initiatorOrigin: 'https://dev.example.com' }),
    ).toEqual(allowed);
  });

  test('keeps a page public after its name is rebound to this computer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const page = { initiatorOrigin: 'https://shop.example.com' };
    await request('https://shop.example.com/', { resourceType: 'mainFrame' });
    await vi.advanceTimersByTimeAsync(1100);
    hosts['shop.example.com'] = ['127.0.0.1'];

    void request('https://shop.example.com/again', { ...page, resourceType: 'subFrame' });
    vi.useRealTimers();
    await vi.waitFor(() => expect(tab.tab.requestPermission).not.toBeNull());
  });

  test('blames the closest website for requests from sandboxed frames', async () => {
    const frame = {
      origin: 'null',
      parent: { origin: 'https://parent.example.com', parent: null },
    };
    void request('http://127.0.0.1/', { initiatorOrigin: 'null', frame });
    await vi.waitFor(() => expect(tab.tab.requestPermission?.[1]).toBe('parent.example.com'));
  });

  test('blocks opaque requests nobody can answer for', async () => {
    expect(await request('http://127.0.0.1/', { initiatorOrigin: 'null', frame: null })).toEqual(
      blocked,
    );
    expect(await request('http://127.0.0.1/', { webContentsId: undefined })).toEqual(blocked);
  });

  test('blocks names a DNS blocker points to nowhere without asking', async () => {
    hosts['ads.example.net'] = ['0.0.0.0'];
    expect(await request('https://ads.example.net/')).toEqual(blocked);
    expect(tab.tab.requestPermission).toBeNull();
  });

  test('does not resolve names when a proxy does it', async () => {
    proxy = 'PROXY 10.0.0.1:3128';
    hosts['intranet.example.com'] = ['10.0.0.5'];
    expect(await request('https://intranet.example.com/')).toEqual(allowed);
  });

  test('runs the content blocker first', async () => {
    const onBeforeRequest = vi.fn((_details, callback) => callback({ cancel: true }));
    setContentBlocker(session, { onBeforeRequest } as unknown as ElectronBlocker);
    expect(await request('http://127.0.0.1/')).toEqual({ cancel: true });
    expect(tab.tab.requestPermission).toBeNull();

    onBeforeRequest.mockImplementation((_details, callback) => callback({}));
    void request('http://127.0.0.1/');
    await vi.waitFor(() => expect(tab.tab.requestPermission).not.toBeNull());

    tab.tab.cancelPendingRequests();
    setContentBlocker(session, null);
    vi.mocked(permissions.get).mockReturnValue(true);
    onBeforeRequest.mockClear();
    expect(await request('http://127.0.0.1/')).toEqual(allowed);
    expect(onBeforeRequest).not.toHaveBeenCalled();
  });

  test('fetches favicons from the local network only for local or allowed pages', async () => {
    const icon = 'http://192.168.1.1/favicon.ico';
    expect(await canFetchForPage(session, 'https://shop.example.com/', icon)).toBe(false);
    expect(await canFetchForPage(session, 'http://192.168.1.1/', icon)).toBe(true);
    vi.mocked(permissions.get).mockReturnValue(true);
    expect(await canFetchForPage(session, 'https://shop.example.com/', icon)).toBe(true);
  });
});
