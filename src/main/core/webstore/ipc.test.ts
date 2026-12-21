import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ipcMain, type IpcMainInvokeEvent, type Session } from 'electron';
import { setupWebStoreIPC, registerWebStoreSession } from '.';
import { WEBSTORE_URL_PATTERNS } from './helpers';
import type { WebStore } from './webstore';

type InvokeHandler = (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>;

describe('WebStore IPC', () => {
  const handlers = new Map<string, InvokeHandler>();
  const event = {} as IpcMainInvokeEvent;
  const webstore = {
    beginInstall: vi.fn(async () => ({ value: '' })),
    completeInstall: vi.fn(async () => ({ value: '' })),
    getExtensionStatus: vi.fn(async () => ({ value: 'installable' })),
    getAll: vi.fn(async () => ({ value: [] })),
    get: vi.fn(async () => ({ value: null })),
    uninstall: vi.fn(async () => ({})),
    setEnabled: vi.fn(async () => ({})),
    installPrompt: vi.fn(() => ({ id: 'x' })),
    respondInstallPrompt: vi.fn(() => true),
  };
  const window = { id: 3, modal: { id: 50 } };
  const internalSession = {};
  const browser = {
    getWindow: (id: number) => (id === 3 ? window : null),
    isInternalSession: (ses: unknown) => ses === internalSession,
  };

  beforeEach(() => {
    handlers.clear();
    webstore.installPrompt.mockClear();
    webstore.respondInstallPrompt.mockClear();
    vi.spyOn(ipcMain, 'handle').mockImplementation((channel: string, handler: InvokeHandler) => {
      handlers.set(channel, handler);
    });
    setupWebStoreIPC(webstore as unknown as WebStore, browser as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('routes every channel to the WebStore', async () => {
    await handlers.get('webstore:begin-install')?.(event, { id: 'x' });
    expect(webstore.beginInstall).toHaveBeenCalledWith(event, { id: 'x' });
    await handlers.get('webstore:complete-install')?.(event, 'x');
    expect(webstore.completeInstall).toHaveBeenCalledWith(event, 'x');
    await handlers.get('webstore:get-extension-status')?.(event, 'x', '{}');
    expect(webstore.getExtensionStatus).toHaveBeenCalledWith(event, 'x');
    await handlers.get('webstore:management-get-all')?.(event);
    expect(webstore.getAll).toHaveBeenCalledWith(event);
    await handlers.get('webstore:management-get')?.(event, 'x');
    expect(webstore.get).toHaveBeenCalledWith(event, 'x');
    await handlers.get('webstore:management-uninstall')?.(event, 'x', { showConfirmDialog: true });
    expect(webstore.uninstall).toHaveBeenCalledWith(event, 'x', { showConfirmDialog: true });
    await handlers.get('webstore:management-set-enabled')?.(event, 'x', false);
    expect(webstore.setEnabled).toHaveBeenCalledWith(event, 'x', false);
  });

  function modalEvent(senderId: number) {
    return {
      sender: {
        id: senderId,
        getURL: () => 'awesomeb://webstore-install',
        session: internalSession,
      },
    };
  }

  test('serves the install prompt only to the window modal', async () => {
    const get = handlers.get('webstore:install-prompt-get');
    expect(await get?.(modalEvent(50) as never, { winId: 3 })).toEqual({ id: 'x' });
    expect(webstore.installPrompt).toHaveBeenCalledWith(3, 50);

    webstore.installPrompt.mockClear();
    expect(await get?.(modalEvent(51) as never, { winId: 3 })).toBeUndefined();
    expect(await get?.(modalEvent(50) as never, { winId: 4 })).toBeUndefined();
    expect(webstore.installPrompt).not.toHaveBeenCalled();
  });

  test('accepts the answer only from the window modal and only a literal true', async () => {
    const respond = handlers.get('webstore:install-prompt-respond');
    expect(await respond?.(modalEvent(50) as never, { winId: 3, accepted: true })).toBe(true);
    expect(webstore.respondInstallPrompt).toHaveBeenLastCalledWith(3, 50, true);
    await respond?.(modalEvent(50) as never, { winId: 3, accepted: 'yes' });
    expect(webstore.respondInstallPrompt).toHaveBeenLastCalledWith(3, 50, false);

    webstore.respondInstallPrompt.mockClear();
    expect(await respond?.(modalEvent(51) as never, { winId: 3, accepted: true })).toBeUndefined();
    expect(webstore.respondInstallPrompt).not.toHaveBeenCalled();
  });
});

describe('registerWebStoreSession', () => {
  test('rewrites headers only for Web Store requests', () => {
    let filter: unknown;
    let listener:
      | ((
          details: { url: string; requestHeaders: Record<string, string> },
          callback: (response: { requestHeaders: Record<string, string> }) => void,
        ) => void)
      | undefined;
    const ses = {
      webRequest: {
        onBeforeSendHeaders: (f: unknown, l: typeof listener) => {
          filter = f;
          listener = l;
        },
      },
    } as unknown as Session;

    registerWebStoreSession(ses);

    expect(filter).toEqual({ urls: WEBSTORE_URL_PATTERNS });
    const ua =
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) awesomeb/1.0.0 Chrome/142.0.0.0 Electron/45.6.1 Safari/537.36';
    const callback = vi.fn();
    listener?.(
      { url: 'https://chromewebstore.google.com/', requestHeaders: { 'User-Agent': ua } },
      callback,
    );
    expect(callback).toHaveBeenCalledWith({
      requestHeaders: {
        'User-Agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
      },
    });

    const other = vi.fn();
    listener?.({ url: 'https://example.com/', requestHeaders: { 'User-Agent': ua } }, other);
    expect(other).toHaveBeenCalledWith({ requestHeaders: { 'User-Agent': ua } });
  });
});
