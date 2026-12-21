import { describe, expect, test, beforeEach, vi } from 'vitest';
import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import log from 'electron-log';
import { Browser, WelcomeWindow, partitions } from '@/core';
import {
  createHandler,
  internalSenderChecker,
  tabChecker,
  welcomeWindowChecker,
  windowChecker,
} from './ipc';

function makeEvent(url: string, id: number): IpcMainInvokeEvent {
  return { sender: { getURL: () => url, id } } as unknown as IpcMainInvokeEvent;
}

function fakeWelcomeWindow(id: number): WelcomeWindow {
  return { webContentsID: id } as unknown as WelcomeWindow;
}

describe('welcomeWindowChecker', () => {
  let browser: Browser;

  beforeEach(() => {
    browser = new Browser();
  });

  describe('accepted welcome URLs', () => {
    // Production loads the welcome page via loadFile, which yields a file:// URL
    // pointing at the absolute path on disk. The pathname always ends with
    // /welcome/index.html.
    // Dev (Astro) returns http://localhost:4321/welcome?theme=... with no
    // trailing slash on the path; the pathname is just /welcome.
    test.each([
      [
        'production: file:// with full path and query',
        'file:///Users/me/app/dist-electron/renderer/welcome/index.html?theme=cupcake',
      ],
      [
        'production: file:// with full path, no query',
        'file:///Users/me/app/dist-electron/renderer/welcome/index.html',
      ],
      ['dev: http with no trailing slash and query', 'http://localhost:4321/welcome?theme=cupcake'],
      ['dev: http with trailing slash and query', 'http://localhost:4321/welcome/?theme=cupcake'],
      ['dev: http with trailing slash, no query', 'http://localhost:4321/welcome/'],
      ['dev: http, no query, no trailing slash', 'http://localhost:4321/welcome'],
    ])('accepts %s', (_label, url) => {
      const win = fakeWelcomeWindow(42);
      browser.setWelcomeWindow(win);

      const result = welcomeWindowChecker(browser, makeEvent(url, 42), {});

      expect(result).not.toBeNull();
      expect(result?.win).toBe(win);
    });
  });

  describe('rejected URLs', () => {
    test.each([
      ['another page (window)', 'http://localhost:4321/window?theme=cupcake'],
      [
        'another page (settings) via file://',
        'file:///Users/me/app/dist-electron/renderer/settings/index.html?theme=cupcake',
      ],
      ['welcome as prefix of longer word (dev)', 'http://localhost:4321/welcome-page?x=1'],
      ['welcome as suffix of longer word (dev)', 'http://localhost:4321/foo-welcome?x=1'],
      [
        'welcome as prefix of longer word (file://)',
        'file:///Users/me/app/dist-electron/renderer/welcome-fake/index.html',
      ],
      ['chrome://settings (unrelated scheme)', 'chrome://settings/'],
      ['about:blank', 'about:blank'],
      ['empty path', 'http://localhost:4321'],
    ])('rejects %s', (_label, url) => {
      const win = fakeWelcomeWindow(42);
      browser.setWelcomeWindow(win);

      const result = welcomeWindowChecker(browser, makeEvent(url, 42), {});

      expect(result).toBeNull();
    });
  });

  describe('browser state', () => {
    test('rejects when no welcome window has been set', () => {
      const result = welcomeWindowChecker(
        browser,
        makeEvent('file:///path/to/welcome/index.html?theme=cupcake', 42),
        {},
      );
      expect(result).toBeNull();
    });

    test('rejects when webContents id does not match the welcome window', () => {
      browser.setWelcomeWindow(fakeWelcomeWindow(42));
      const result = welcomeWindowChecker(
        browser,
        makeEvent('file:///path/to/welcome/index.html?theme=cupcake', 99),
        {},
      );
      expect(result).toBeNull();
    });

    test('URL check happens first - bad URL with matching id still rejects', () => {
      browser.setWelcomeWindow(fakeWelcomeWindow(42));
      const result = welcomeWindowChecker(
        browser,
        makeEvent('http://localhost:4321/window', 42),
        {},
      );
      expect(result).toBeNull();
    });

    test('URL check happens first - good URL with no welcome window still rejects', () => {
      const result = welcomeWindowChecker(
        browser,
        makeEvent('file:///path/to/welcome/index.html?theme=cupcake', 42),
        {},
      );
      expect(result).toBeNull();
    });
  });
});

describe('createHandler logging', () => {
  async function invoke(options?: { logArgs?: boolean }) {
    const handle = vi.spyOn(ipcMain, 'handle');
    const debug = vi.spyOn(log.scope('IPCEventManager'), 'debug');

    createHandler('test:channel', 'handle', new Browser(), [], async () => null, options);

    const listener = handle.mock.calls.at(-1)?.[1] as (
      event: IpcMainInvokeEvent,
      args: Record<string, unknown>,
    ) => Promise<unknown>;
    await listener(makeEvent('https://example.com/', 1), {
      secret: 'https://example.com/?token=abc',
    });

    const logged = debug.mock.calls.map((call) => call.join(' ')).join('\n');
    handle.mockRestore();
    debug.mockRestore();
    return logged;
  }

  test('logs the call arguments by default', async () => {
    expect(await invoke()).toContain('token=abc');
  });

  test('omits the call arguments and the sender URL when logArgs is false', async () => {
    const logged = await invoke({ logArgs: false });

    expect(logged).toContain('[test:channel] received');
    expect(logged).not.toContain('token=abc');
    expect(logged).not.toContain('example.com');
  });
});

describe('sender session checks', () => {
  let browser: Browser;

  function senderEvent(id: number, session: unknown): IpcMainInvokeEvent {
    return { sender: { id, session, getURL: () => '' } } as unknown as IpcMainInvokeEvent;
  }

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    browser.createWindow(1).createDefaultDesktops();
  });

  test('windowChecker accepts a sender from the internal session', () => {
    const result = windowChecker(browser, senderEvent(5, partitions.internal.ses), { winId: 1 });

    expect(result?.win.id).toBe(1);
  });

  test.each(['default', 'private'] as const)(
    'windowChecker rejects a sender from the %s session',
    (name) => {
      const event = senderEvent(5, partitions[name].ses);

      expect(windowChecker(browser, event, { winId: 1 })).toBeNull();
    },
  );

  test('internalSenderChecker rejects a sender from a website session', () => {
    expect(internalSenderChecker(browser, senderEvent(5, partitions.default.ses), {})).toBeNull();
    expect(internalSenderChecker(browser, senderEvent(5, partitions.internal.ses), {})).toEqual({});
  });

  test('tabChecker does not let a tab act on another tab', async () => {
    const own = (await browser.openURL('https://own.example.com'))!;
    const other = (await browser.openURL('https://other.example.com'))!;
    vi.spyOn(other.tab, 'webContentsId', 'get').mockReturnValue(own.tab.webContentsId + 1000);
    const event = senderEvent(own.tab.webContentsId, partitions.default.ses);

    expect(tabChecker(browser, event, { tabId: other.tab.id })).toBeNull();
    expect(tabChecker(browser, event, { tabId: own.tab.id })?.tab.tab.id).toBe(own.tab.id);
  });

  test('tabChecker lets the internal UI name any tab', async () => {
    const other = (await browser.openURL('https://other.example.com'))!;
    const event = senderEvent(77, partitions.internal.ses);

    expect(tabChecker(browser, event, { tabId: other.tab.id })?.tab.tab.id).toBe(other.tab.id);
  });
});
