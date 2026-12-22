import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as electron from 'electron';
import type {
  DisplayMediaRequestHandlerHandlerRequest,
  SaveDialogReturnValue,
  Session,
  WebContents,
} from 'electron';
import { adblocker, Browser, config, partitions, permissions, Window } from '@/core';
import { safeBrowsing } from '@/core/safe-browsing';
import { handleDisplayMediaRequest, registerSessionEvents } from '@/core/browser/events.session';
import { EDownloadStatus, type IWinDesConTab } from '~/types';

type TCheckHandler = (
  webContents: unknown,
  permission: string,
  requestingOrigin: string,
) => boolean;

function registerCheckHandler(): TCheckHandler {
  let checkHandler: TCheckHandler | null = null;
  const ses = {
    setDisplayMediaRequestHandler: () => undefined,
    on: () => undefined,
    setPermissionRequestHandler: () => undefined,
    setPermissionCheckHandler: (fn: TCheckHandler) => {
      checkHandler = fn;
    },
  } as unknown as Session;
  registerSessionEvents(new Browser(), ses);
  return checkHandler!;
}

beforeEach(() => {
  vi.spyOn(adblocker, 'enable').mockResolvedValue();
  vi.spyOn(adblocker, 'init').mockResolvedValue();
});

describe('Session permission check handler', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('reports geolocation as denied when the user denied it for the host', () => {
    const get = vi.spyOn(permissions, 'get').mockReturnValue(false);
    const check = registerCheckHandler();

    expect(check(null, 'geolocation', 'https://www.google.com')).toBe(false);
    expect(get).toHaveBeenCalledWith('www.google.com', 'geolocation');
  });

  test('reports geolocation as granted when the user granted it', () => {
    vi.spyOn(permissions, 'get').mockReturnValue(true);
    const check = registerCheckHandler();

    expect(check(null, 'geolocation', 'https://www.google.com')).toBe(true);
  });

  test('keeps the default answer for geolocation without a stored decision', () => {
    vi.spyOn(permissions, 'get').mockReturnValue(null);
    const check = registerCheckHandler();

    expect(check(null, 'geolocation', 'https://www.google.com')).toBe(true);
  });

  test('keeps the default answer for an invalid origin', () => {
    const get = vi.spyOn(permissions, 'get');
    const check = registerCheckHandler();

    expect(check(null, 'geolocation', '')).toBe(true);
    expect(get).not.toHaveBeenCalled();
  });

  test('does not consult stored decisions for other permissions', () => {
    const get = vi.spyOn(permissions, 'get').mockReturnValue(false);
    const check = registerCheckHandler();

    expect(check(null, 'fullscreen', 'https://www.google.com')).toBe(true);
    expect(check(null, 'deprecated-sync-clipboard-read', 'https://www.google.com')).toBe(false);
    expect(get).not.toHaveBeenCalled();
  });
});

describe('Session permission check handler for prompted permissions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test.each(['clipboard-read', 'media', 'notifications'])(
    'reports %s as denied without a stored grant',
    (name) => {
      vi.spyOn(permissions, 'get').mockReturnValue(null);
      const check = registerCheckHandler();

      expect(check(null, name, 'https://evil.example.com')).toBe(false);
      expect(check(null, name, '')).toBe(false);
    },
  );

  test.each(['clipboard-read', 'media', 'notifications'])(
    'reports %s as granted when the user granted it',
    (name) => {
      const get = vi.spyOn(permissions, 'get').mockReturnValue(true);
      const check = registerCheckHandler();

      expect(check(null, name, 'https://meet.example.com')).toBe(true);
      expect(get).toHaveBeenCalledWith('meet.example.com', name);
    },
  );
});

describe('Session permission check handler defaults', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test.each([
    'local-fonts',
    'idle-detection',
    'local-network-access',
    'loopback-network',
    'hid',
    'serial',
    'usb',
    'some-future-permission',
  ])('denies %s until the user grants it', (name) => {
    const get = vi.spyOn(permissions, 'get').mockReturnValue(null);
    const check = registerCheckHandler();

    expect(check(null, name, 'https://evil.example.com')).toBe(false);
    get.mockReturnValue(true);
    expect(check(null, name, 'https://evil.example.com')).toBe(true);
  });
});

describe('Session permission check handler keys', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('does not reuse an https grant for the http version of the site', () => {
    const get = vi
      .spyOn(permissions, 'get')
      .mockImplementation((host) => (host === 'meet.example.com' ? true : null));
    const check = registerCheckHandler();

    expect(check(null, 'media', 'https://meet.example.com')).toBe(true);
    expect(check(null, 'media', 'http://meet.example.com')).toBe(false);
    expect(get).toHaveBeenCalledWith('http://meet.example.com', 'media');
  });
});

describe('Session permission request handler', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('does not grant clipboard-read automatically with standard permissions', async () => {
    vi.spyOn(config, 'isStandardPermissions', 'get').mockReturnValue(true);
    let handler: ((...args: unknown[]) => Promise<void>) | null = null;
    const ses = {
      setDisplayMediaRequestHandler: () => undefined,
      on: () => undefined,
      setPermissionRequestHandler: (fn: (...args: unknown[]) => Promise<void>) => {
        handler = fn;
      },
      setPermissionCheckHandler: () => undefined,
    } as unknown as Session;
    registerSessionEvents(new Browser(), ses);

    const callback = vi.fn();
    await handler!(
      { id: 424242, getURL: () => 'https://evil.example.com/' },
      'clipboard-read',
      callback,
      {
        requestingUrl: 'https://evil.example.com/',
      },
    );

    expect(callback).toHaveBeenCalledWith(false);
  });
});

describe('External protocol requests', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('a grant for one protocol does not open another one', async () => {
    const browser = new Browser();
    partitions.init();
    const window = browser.createWindow(1);
    window.createDefaultDesktops();
    const { tab } = (await browser.openURL('https://shop.example.com', { selectTab: true }))!;
    vi.spyOn(permissions, 'get').mockImplementation((_host, name) =>
      name === 'openExternal:mailto' || name === 'openExternal' ? true : null,
    );
    const open = vi.spyOn(window.modal, 'open');
    let handler: ((...args: unknown[]) => Promise<void>) | null = null;
    registerSessionEvents(browser, {
      setDisplayMediaRequestHandler: () => undefined,
      on: () => undefined,
      setPermissionRequestHandler: (fn: (...args: unknown[]) => Promise<void>) => {
        handler = fn;
      },
      setPermissionCheckHandler: () => undefined,
    } as unknown as Session);
    const wc = { id: tab.webContentsId, getURL: () => 'https://shop.example.com/' };
    const request = (externalURL: string, callback: (granted: boolean) => void) =>
      handler!(wc, 'openExternal', callback, {
        externalURL,
        requestingUrl: 'https://shop.example.com/',
      });

    const mail = vi.fn();
    await request('mailto:a@example.com', mail);
    expect(mail).toHaveBeenCalledWith(true);

    const other = vi.fn();
    await request('Ms-Danger:run', other);
    expect(other).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith(
      'request-permission',
      expect.objectContaining({
        query: expect.objectContaining({ permission: 'openExternal:ms-danger' }),
      }),
    );
  });
});

describe('handleDisplayMediaRequest', () => {
  let browser: Browser;
  let window: Window;
  let tab: IWinDesConTab;
  const fakeWebContents = electron.webContents as unknown as { fromFrame?: unknown };

  function request(): DisplayMediaRequestHandlerHandlerRequest {
    return {
      frame: {},
      securityOrigin: 'https://meet.example.com',
      videoRequested: true,
      audioRequested: false,
      userGesture: true,
    } as unknown as DisplayMediaRequestHandlerHandlerRequest;
  }

  beforeEach(async () => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
    tab = (await browser.openURL('https://meet.example.com', { selectTab: true }))!;
    fakeWebContents.fromFrame = vi.fn(
      () =>
        ({ id: tab.tab.webContentsId, getURL: () => 'https://meet.example.com/' }) as WebContents,
    );
    vi.spyOn(electron.desktopCapturer, 'getSources').mockResolvedValue([
      { id: 'screen:1' } as electron.DesktopCapturerSource,
    ]);
  });

  afterEach(() => {
    delete fakeWebContents.fromFrame;
    vi.restoreAllMocks();
  });

  test('asks the user before sharing the screen', async () => {
    const open = vi.spyOn(window.modal, 'open');
    const callback = vi.fn();

    const pending = handleDisplayMediaRequest(browser, request(), callback);
    await Promise.resolve();

    expect(callback).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith(
      'request-permission',
      expect.objectContaining({
        query: expect.objectContaining({ permission: 'display-capture', host: 'meet.example.com' }),
      }),
    );

    tab.tab.requestPermission![3](true);
    await pending;

    expect(callback).toHaveBeenCalledWith({ video: { id: 'screen:1' } });
  });

  test('shares nothing when the user refuses', async () => {
    const callback = vi.fn();

    const pending = handleDisplayMediaRequest(browser, request(), callback);
    await Promise.resolve();
    tab.tab.requestPermission![3](false);
    await pending;

    expect(callback).toHaveBeenCalledWith({});
    expect(electron.desktopCapturer.getSources).not.toHaveBeenCalled();
  });

  test('shares nothing when the request does not come from a tab', async () => {
    fakeWebContents.fromFrame = vi.fn(() => ({ id: 999999, getURL: () => '' }) as WebContents);
    const callback = vi.fn();

    await handleDisplayMediaRequest(browser, request(), callback);

    expect(callback).toHaveBeenCalledWith({});
  });
});

describe('Session download handler', () => {
  let browser: Browser;
  let onDownload: (event: unknown, item: unknown, wc: unknown) => Promise<void>;

  function downloadItem(chain: string[]) {
    let savePath = '';
    const listeners = new Map<string, (event: unknown, state: string) => void>();
    return {
      getFilename: () => 'invoice.pdf.exe',
      getURL: () => chain[chain.length - 1],
      getURLChain: () => chain,
      cancel: vi.fn(),
      setSavePath: vi.fn((value: string) => {
        savePath = value;
      }),
      getSavePath: () => savePath,
      setSaveDialogOptions: vi.fn(),
      getTotalBytes: () => 10,
      getReceivedBytes: () => 10,
      isPaused: () => false,
      on: (name: string, fn: (event: unknown, state: string) => void) => listeners.set(name, fn),
      once: vi.fn(),
      emit: (name: string, state: string) => listeners.get(name)?.({}, state),
    };
  }

  function askBeforeDownload(ask: boolean) {
    vi.spyOn(config, 'askBeforeDownload', 'get').mockReturnValue(ask);
  }

  beforeEach(async () => {
    askBeforeDownload(false);
    browser = new Browser();
    partitions.init();
    browser.createWindow(1).createDefaultDesktops();
    const ses = {
      setDisplayMediaRequestHandler: () => undefined,
      on: (name: string, fn: typeof onDownload) => {
        if (name === 'will-download') onDownload = fn;
      },
      setPermissionRequestHandler: () => undefined,
      setPermissionCheckHandler: () => undefined,
    } as unknown as Session;
    registerSessionEvents(browser, ses);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('cancels a download that went through a dangerous URL', async () => {
    const tab = (await browser.openURL('https://shop.example.com'))!;
    vi.spyOn(safeBrowsing, 'check').mockImplementation((url) =>
      url.includes('evil') ? 'blocklist' : null,
    );
    const add = vi.spyOn(browser.downloads, 'add');
    const item = downloadItem(['https://evil.example.com/get', 'https://cdn.example.com/file']);

    await onDownload({}, item, { id: tab.tab.webContentsId });

    expect(item.cancel).toHaveBeenCalled();
    expect(item.setSavePath).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
  });

  test.each([{ id: 999999 }, undefined])(
    'checks and lists downloads that do not come from a tab',
    async (wc) => {
      const check = vi.spyOn(safeBrowsing, 'check').mockReturnValue('blocklist');
      const add = vi.spyOn(browser.downloads, 'add').mockImplementation(() => undefined as never);
      const blocked = downloadItem(['https://evil.example.com/get']);

      await onDownload({}, blocked, wc);
      expect(blocked.cancel).toHaveBeenCalled();

      check.mockReturnValue(null);
      const allowed = downloadItem(['https://cdn.example.com/file']);
      await onDownload({}, allowed, wc);
      expect(add).toHaveBeenCalledWith(allowed);
    },
  );

  test('saves a download from a safe URL', async () => {
    const tab = (await browser.openURL('https://shop.example.com'))!;
    vi.spyOn(safeBrowsing, 'check').mockReturnValue(null);
    vi.spyOn(browser.downloads, 'add').mockImplementation(() => undefined as never);
    const item = downloadItem(['https://cdn.example.com/file']);

    await onDownload({}, item, { id: tab.tab.webContentsId });

    expect(item.cancel).not.toHaveBeenCalled();
    expect(item.setSavePath).toHaveBeenCalled();
  });

  describe('when asking where to save', () => {
    let folder: string;
    let answers: ((filePath: string | null) => void)[];

    beforeEach(() => {
      folder = fs.mkdtempSync(path.join(os.tmpdir(), 'awesomeb-downloads-'));
      answers = [];
      askBeforeDownload(true);
      const getProperty = config.getProperty.bind(config);
      vi.spyOn(config, 'getProperty').mockImplementation(((key: 'downloadsFolder') =>
        key === 'downloadsFolder' ? folder : getProperty(key)) as never);
      vi.spyOn(safeBrowsing, 'check').mockReturnValue(null);
      electron.dialog.showSaveDialog = vi.fn(
        () =>
          new Promise((resolve) => {
            answers.push((filePath) =>
              resolve({ canceled: !filePath, filePath: filePath ?? '' } as SaveDialogReturnValue),
            );
          }),
      ) as never;
    });

    afterEach(() => {
      fs.rmSync(folder, { recursive: true, force: true });
    });

    function start() {
      const item = downloadItem(['https://cdn.example.com/file']);
      const settled = onDownload({}, item, undefined);
      return { item, settled };
    }

    function finish(item: ReturnType<typeof downloadItem>) {
      fs.writeFileSync(item.getSavePath(), 'content');
      item.emit('done', 'completed');
    }

    test('downloads to a temporary file and moves it to the chosen path', async () => {
      const { item, settled } = start();
      expect(item.getSavePath()).toMatch(/\.awdownload$/);
      finish(item);
      await vi.waitFor(() => expect(answers).toHaveLength(1));
      expect(browser.downloads.all).toHaveLength(0);

      const target = path.join(folder, 'chosen.exe');
      answers[0](target);
      await settled;

      expect(fs.readdirSync(folder)).toEqual(['chosen.exe']);
      expect(browser.downloads.get(target)?.status).toBe(EDownloadStatus.Completed);
    });

    test('moves the file when it finishes after the answer', async () => {
      const { item, settled } = start();
      await vi.waitFor(() => expect(answers).toHaveLength(1));
      const target = path.join(folder, 'chosen.exe');
      answers[0](target);
      await settled;
      expect(browser.downloads.get(target)?.status).toBe(EDownloadStatus.Idle);

      finish(item);
      await vi.waitFor(() =>
        expect(browser.downloads.get(target)?.status).toBe(EDownloadStatus.Completed),
      );
      expect(fs.readdirSync(folder)).toEqual(['chosen.exe']);
    });

    test('leaves nothing behind when the question is cancelled', async () => {
      const finished = start();
      finish(finished.item);
      const running = start();
      await vi.waitFor(() => expect(answers).toHaveLength(1));
      answers[0](null);
      await vi.waitFor(() => expect(answers).toHaveLength(2));
      answers[1](null);
      await Promise.all([finished.settled, running.settled]);

      expect(running.item.cancel).toHaveBeenCalled();
      expect(fs.readdirSync(folder)).toEqual([]);
      expect(browser.downloads.all).toHaveLength(0);
    });

    test('asks one question at a time and limits how many can wait', async () => {
      const started = Array.from({ length: 11 }, start);
      await vi.waitFor(() => expect(answers).toHaveLength(1));
      expect(started[9].item.cancel).not.toHaveBeenCalled();
      expect(started[10].item.cancel).toHaveBeenCalled();

      for (let index = 0; index < 10; index++) {
        await vi.waitFor(() => expect(answers).toHaveLength(index + 1));
        answers[index](null);
      }
      await Promise.all(started.map(({ settled }) => settled));

      const next = start();
      await vi.waitFor(() => expect(answers).toHaveLength(11));
      expect(next.item.cancel).not.toHaveBeenCalled();
      answers[10](null);
      await next.settled;
    });
  });
});
