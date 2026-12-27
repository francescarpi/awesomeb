import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { Browser } from '@/core';
import { setupExtensionsIPC, setupExtensionsServiceWorkerIPC } from './ipc';

type InvokeHandler = (event: IpcMainInvokeEvent, args: Record<string, unknown>) => Promise<unknown>;

describe('Extensions IPC', () => {
  const handlers = new Map<string, InvokeHandler>();
  let browser: Browser;

  beforeEach(() => {
    handlers.clear();
    vi.spyOn(ipcMain, 'handle').mockImplementation((channel: string, handler: InvokeHandler) => {
      handlers.set(channel, handler);
    });
    vi.spyOn(ipcMain, 'on').mockImplementation(() => ipcMain);

    browser = new Browser();
    setupExtensionsIPC(browser);
  });

  describe('extensions:uninstall', () => {
    const ID = 'abcdefghijklmnopabcdefghijklmnop';

    function senderEvent(id: number) {
      return { sender: { id, getURL: () => '' } } as unknown as IpcMainInvokeEvent;
    }

    beforeEach(() => {
      vi.spyOn(browser, 'tabs', 'get').mockReturnValue([
        { tab: { url: 'awesomeb://extensions/', webContentsId: 5 } },
        { tab: { url: 'https://evil.test/', webContentsId: 6 } },
      ] as never);
      vi.spyOn(browser.renderer, 'extensions').mockReturnValue({
        path: '/ext',
        extensions: [],
      } as never);
    });

    test('uninstalls from the internal extensions page and returns the refreshed list', async () => {
      const uninstall = vi.spyOn(browser.extensions, 'uninstall').mockResolvedValue();

      const result = await handlers.get('extensions:uninstall')?.(senderEvent(5), { id: ID });

      expect(uninstall).toHaveBeenCalledWith(ID);
      expect(result).toEqual({ path: '/ext', extensions: [] });
    });

    test('ignores any other sender', async () => {
      const uninstall = vi.spyOn(browser.extensions, 'uninstall').mockResolvedValue();

      expect(
        await handlers.get('extensions:uninstall')?.(senderEvent(6), { id: ID }),
      ).toBeUndefined();
      expect(
        await handlers.get('extensions:uninstall')?.(senderEvent(99), { id: ID }),
      ).toBeUndefined();
      expect(uninstall).not.toHaveBeenCalled();
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('registers the CRX message handler', () => {
    expect(handlers.has('extensions:crx-message')).toBe(true);
  });

  test('registers the CRX message handler on a running service worker IPC scope', () => {
    const serviceWorkerHandlers = new Map<string, unknown>();
    const worker = {
      scriptURL: 'chrome-extension:test/service-worker.js',
      ipc: {
        handle: (channel: string, handler: unknown) => serviceWorkerHandlers.set(channel, handler),
        on: (channel: string, handler: unknown) => serviceWorkerHandlers.set(channel, handler),
      },
    };
    const serviceWorkers = {
      getWorkerFromVersionID: () => worker,
      getAllRunning: () => ({ 42: {} }),
      on: vi.fn(),
    };

    setupExtensionsServiceWorkerIPC(new Browser(), { serviceWorkers } as never);

    expect(serviceWorkerHandlers.has('extensions:crx-message')).toBe(true);
    expect(serviceWorkerHandlers.has('extensions:crx-listen')).toBe(true);
  });
});
