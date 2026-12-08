import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createWebStoreCall, installWebStoreApi, WEBSTORE_API, type TWebStoreCall } from './api';
import { withChromeBrandList } from '@/core/webstore/helpers';

type Envelope = { value?: unknown; error?: string };
type ChromeLike = {
  runtime?: { lastError?: { message: string } };
  webstorePrivate: Record<string, (...args: unknown[]) => unknown>;
  management: Record<string, (...args: unknown[]) => unknown>;
};
type ChromeEvent = {
  addListener: (listener: (payload: unknown) => void) => void;
  removeListener: (listener: (payload: unknown) => void) => void;
  hasListener: (listener: (payload: unknown) => void) => boolean;
  hasListeners: () => boolean;
};
type Dispatch = (event: string, payload: unknown) => void;

describe('createWebStoreCall', () => {
  const invoke = vi.fn(async (..._args: unknown[]): Promise<Envelope> => ({ value: '' }));
  const call = createWebStoreCall(invoke, '142.0.7444.59');

  beforeEach(() => invoke.mockClear());

  test.each([
    ['webstorePrivate', 'beginInstallWithManifest3', [{ id: 'x' }], 'webstore:begin-install'],
    ['webstorePrivate', 'completeInstall', ['x'], 'webstore:complete-install'],
    ['webstorePrivate', 'getExtensionStatus', ['x', '{}'], 'webstore:get-extension-status'],
    ['management', 'getAll', [], 'webstore:management-get-all'],
    ['management', 'get', ['x'], 'webstore:management-get'],
    [
      'management',
      'uninstall',
      ['x', { showConfirmDialog: true }],
      'webstore:management-uninstall',
    ],
    ['management', 'setEnabled', ['x', false], 'webstore:management-set-enabled'],
  ])('forwards %s.%s over IPC', async (namespace, method, args, channel) => {
    expect(await call(namespace, method, args)).toEqual({ value: '' });
    expect(invoke).toHaveBeenCalledWith(channel, ...args);
  });

  test.each([
    ['isInIncognitoMode', false],
    ['getBrowserLogin', { login: '' }],
    ['getStoreLogin', ''],
    ['getReferrerChain', ''],
    ['getWebGLStatus', 'webgl_allowed'],
    ['getIsLauncherEnabled', false],
    ['getEphemeralAppsEnabled', false],
    ['isPendingCustodianApproval', false],
    ['getMV2DeprecationStatus', 'inactive'],
    ['getFullChromeVersion', { version_number: '142.0.7444.59', app_name: 'Google Chrome' }],
  ])('answers %s locally', async (method, value) => {
    expect(await call('webstorePrivate', method, [])).toEqual({ value });
    expect(invoke).not.toHaveBeenCalled();
  });

  test('rejects unsupported methods without IPC', async () => {
    expect(await call('webstorePrivate', 'install', [])).toEqual({
      error: 'webstorePrivate.install is not supported',
    });
    expect(invoke).not.toHaveBeenCalled();
  });

  test('declares every webstorePrivate method it answers', () => {
    expect(WEBSTORE_API.webstorePrivate.methods).toEqual(
      expect.arrayContaining([
        'beginInstallWithManifest3',
        'completeInstall',
        'getExtensionStatus',
        'getReferrerChain',
        'isInIncognitoMode',
        'getBrowserLogin',
      ]),
    );
    expect(WEBSTORE_API.management.methods).toEqual(['getAll', 'get', 'uninstall', 'setEnabled']);
  });

  test('declares Chrome enums with Chrome key names', () => {
    expect(WEBSTORE_API.webstorePrivate.enums?.Result).toMatchObject({
      '': '',
      SUCCESS: 'success',
      USER_CANCELLED: 'user_cancelled',
      ALREADY_INSTALLED: 'already_installed',
    });
    expect(WEBSTORE_API.webstorePrivate.enums?.ExtensionInstallStatus).toMatchObject({
      INSTALLABLE: 'installable',
      ENABLED: 'enabled',
      DISABLED: 'disabled',
    });
    expect(WEBSTORE_API.webstorePrivate.enums?.WebGlStatus).toEqual({
      WEBGL_ALLOWED: 'webgl_allowed',
      WEBGL_BLOCKED: 'webgl_blocked',
    });
    expect(WEBSTORE_API.management.enums?.ExtensionInstallType).toMatchObject({
      NORMAL: 'normal',
      DEVELOPMENT: 'development',
    });
  });
});

describe('installWebStoreApi', () => {
  const g = globalThis as unknown as { chrome?: ChromeLike };
  const uaDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'userAgent');
  let previousChrome: ChromeLike | undefined;
  let call: ReturnType<typeof vi.fn<TWebStoreCall>>;
  let dispatch: Dispatch;

  function chrome(): ChromeLike {
    return g.chrome as ChromeLike;
  }

  function event(namespace: 'management', name: string): ChromeEvent {
    return chrome()[namespace][name] as unknown as ChromeEvent;
  }

  beforeEach(() => {
    previousChrome = g.chrome;
    delete g.chrome;
    call = vi.fn<TWebStoreCall>(async () => ({ value: '' }));
    installWebStoreApi(
      WEBSTORE_API,
      call,
      (listener: Dispatch) => {
        dispatch = listener;
      },
      'Chrome-UA',
      withChromeBrandList,
    );
  });

  afterEach(() => {
    g.chrome = previousChrome;
    if (uaDescriptor) Object.defineProperty(Navigator.prototype, 'userAgent', uaDescriptor);
    delete (Navigator.prototype as unknown as Record<string, unknown>).appVersion;
  });

  test('exposes the declared methods and enums', () => {
    for (const method of WEBSTORE_API.webstorePrivate.methods) {
      expect(typeof chrome().webstorePrivate[method]).toBe('function');
    }
    expect(typeof chrome().management.uninstall).toBe('function');
    expect(typeof chrome().management.setEnabled).toBe('function');
    expect((chrome().webstorePrivate.Result as unknown as Record<string, string>).SUCCESS).toBe(
      'success',
    );
  });

  test('dispatches management events to registered listeners only', () => {
    const installed = vi.fn();
    const uninstalled = vi.fn();
    const removed = vi.fn();
    expect(event('management', 'onInstalled').hasListeners()).toBe(false);
    event('management', 'onInstalled').addListener(installed);
    event('management', 'onInstalled').addListener(removed);
    event('management', 'onUninstalled').addListener(uninstalled);
    expect(event('management', 'onInstalled').hasListener(removed)).toBe(true);
    event('management', 'onInstalled').removeListener(removed);
    expect(event('management', 'onInstalled').hasListener(removed)).toBe(false);
    expect(event('management', 'onInstalled').hasListeners()).toBe(true);

    dispatch('management.onInstalled', { id: 'x', enabled: true });
    dispatch('management.onUninstalled', 'x');
    dispatch('management.unknown', 'x');
    dispatch('toString', 'x');

    expect(installed.mock.calls).toEqual([[{ id: 'x', enabled: true }]]);
    expect(uninstalled.mock.calls).toEqual([['x']]);
    expect(removed).not.toHaveBeenCalled();
  });

  test('a throwing listener does not stop the others', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const after = vi.fn();
    event('management', 'onEnabled').addListener(() => {
      throw new Error('boom');
    });
    event('management', 'onEnabled').addListener(after);

    expect(() => dispatch('management.onEnabled', { id: 'x' })).not.toThrow();

    expect(after).toHaveBeenCalledWith({ id: 'x' });
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  test('rejects promises with the error message even when a result accompanies it', async () => {
    call.mockResolvedValueOnce({ value: 'user_cancelled', error: 'User cancelled install' });
    await expect(
      chrome().webstorePrivate.beginInstallWithManifest3({ id: 'x', manifest: '{}' }),
    ).rejects.toThrow(new Error('User cancelled install'));
    expect(call).toHaveBeenCalledWith('webstorePrivate', 'beginInstallWithManifest3', [
      { id: 'x', manifest: '{}' },
    ]);
  });

  test('resolves promises with the value on success', async () => {
    call.mockResolvedValueOnce({ value: '' });
    await expect(
      chrome().webstorePrivate.beginInstallWithManifest3({ id: 'x', manifest: '{}' }),
    ).resolves.toBe('');
    call.mockResolvedValueOnce({});
    await expect(chrome().webstorePrivate.completeInstall('x')).resolves.toBeUndefined();
  });

  test('uninstall settles its promise and callback on success and failure', async () => {
    call.mockResolvedValueOnce({});
    await expect(
      chrome().management.uninstall('x', { showConfirmDialog: true }),
    ).resolves.toBeUndefined();
    expect(call).toHaveBeenLastCalledWith('management', 'uninstall', [
      'x',
      { showConfirmDialog: true },
    ]);

    call.mockResolvedValueOnce({ error: 'User cancelled uninstall' });
    await expect(chrome().management.uninstall('x')).rejects.toThrow('User cancelled uninstall');

    call.mockResolvedValueOnce({});
    const ok = await new Promise((resolve) =>
      chrome().management.uninstall('x', {}, () => resolve(chrome().runtime?.lastError ?? null)),
    );
    expect(ok).toBeNull();

    call.mockResolvedValueOnce({ error: 'User cancelled uninstall' });
    const failed = await new Promise((resolve) =>
      chrome().management.uninstall('x', {}, () => resolve(chrome().runtime?.lastError)),
    );
    expect(failed).toEqual({ message: 'User cancelled uninstall' });
    expect(chrome().runtime).toBeUndefined();
  });

  test('settles the promise when the call itself fails', async () => {
    call.mockRejectedValueOnce(new Error('ipc down'));
    await expect(chrome().management.setEnabled('x', true)).rejects.toThrow('ipc down');
    call.mockRejectedValueOnce(new Error('ipc down'));
    const lastError = await new Promise((resolve) =>
      chrome().management.setEnabled('x', true, () => resolve(chrome().runtime?.lastError)),
    );
    expect(lastError).toEqual({ message: 'ipc down' });
  });

  test('calls callbacks with lastError set only during the callback', async () => {
    call.mockResolvedValueOnce({ value: 'invalid_id', error: 'Invalid extension id' });
    const seen = await new Promise<{ result: unknown; lastError: unknown }>((resolve) => {
      const returned = chrome().webstorePrivate.completeInstall('x', (result: unknown) =>
        resolve({ result, lastError: chrome().runtime?.lastError }),
      );
      expect(returned).toBeUndefined();
    });
    expect(seen).toEqual({ result: 'invalid_id', lastError: { message: 'Invalid extension id' } });
    expect(call).toHaveBeenCalledWith('webstorePrivate', 'completeInstall', ['x']);
    expect(chrome().runtime).toBeUndefined();
  });

  test('passes optional arguments before the callback', async () => {
    call.mockResolvedValueOnce({ value: 'enabled' });
    const status = await new Promise((resolve) =>
      chrome().webstorePrivate.getExtensionStatus('x', resolve),
    );
    expect(status).toBe('enabled');
    expect(call).toHaveBeenCalledWith('webstorePrivate', 'getExtensionStatus', ['x']);
  });

  test('rejects promises when there is an error and no value', async () => {
    call.mockResolvedValueOnce({ error: 'Invalid extension id' });
    await expect(chrome().webstorePrivate.getExtensionStatus('x')).rejects.toThrow(
      'Invalid extension id',
    );
  });

  test('overrides navigator.userAgent', () => {
    expect(navigator.userAgent).toBe('Chrome-UA');
  });
});
