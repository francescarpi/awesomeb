import { beforeEach, describe, expect, test, vi } from 'vitest';
import { EventEmitter } from 'events';
import type { IpcMainInvokeEvent, Session } from 'electron';
import {
  WebStore,
  type IWebStoreExtensions,
  type IWebStoreHost,
  type IWebStoreTarget,
} from './webstore';
import { WEBSTORE_EVENT_CHANNEL } from './helpers';
import type { IExtension } from '~/types';

const ID = 'abcdefghijklmnopabcdefghijklmnop';
const STORE_URL = `https://chromewebstore.google.com/detail/sample/${ID}`;
const MANIFEST = JSON.stringify({ manifest_version: 3, name: 'Sample', version: '1.0.0' });

const defaultSession = { name: 'default' } as unknown as Session;
const privateSession = { name: 'private' } as unknown as Session;
const internalSession = { name: 'internal' } as unknown as Session;

function makeEvent(url = STORE_URL, session: object = defaultSession, senderId = 7) {
  return {
    sender: { id: senderId, session },
    senderFrame: { url },
  } as unknown as IpcMainInvokeEvent;
}

function makeExtension(overrides: Partial<IExtension> = {}): IExtension {
  return {
    id: ID,
    manifest: { manifest_version: 3, name: 'Sample', version: '1.0.0' },
    manifestPath: '/tmp/manifest.json',
    icon: null,
    enabled: true,
    source: 'webstore',
    ...overrides,
  } as IExtension;
}

describe('WebStore', () => {
  let installed: Record<string, IExtension>;
  let extensions: IWebStoreExtensions & {
    installFromWebStore: ReturnType<typeof vi.fn>;
    uninstall: ReturnType<typeof vi.fn>;
    toggle: ReturnType<typeof vi.fn>;
  };
  let confirmUninstall: ReturnType<typeof vi.fn<IWebStoreHost['confirmUninstall']>>;
  let targets: IWebStoreTarget[];
  let webstore: WebStore;

  beforeEach(() => {
    installed = {};
    extensions = {
      getExtension: (id: string) => installed[id] ?? null,
      get all() {
        return Object.values(installed);
      },
      installFromWebStore: vi.fn(async (id: string) => {
        installed[id] = makeExtension({ id });
        return installed[id];
      }),
      uninstall: vi.fn(async (id: string) => {
        delete installed[id];
      }),
      toggle: vi.fn((id: string) => {
        installed[id] = { ...installed[id], enabled: !installed[id].enabled };
        return installed[id];
      }),
    };
    confirmUninstall = vi.fn<IWebStoreHost['confirmUninstall']>(async () => true);
    targets = [];
    webstore = new WebStore(
      extensions,
      {
        isPrivateSession: (ses) => ses === privateSession,
        isExtensionSession: (ses) => ses === defaultSession,
      },
      { confirmUninstall, targets: () => targets },
    );
  });

  async function approve(event = makeEvent()) {
    return webstore.beginInstall(event, { id: ID, manifest: MANIFEST });
  }

  describe('beginInstall', () => {
    test('approves a valid request from the store', async () => {
      expect(await approve()).toEqual({ value: '' });
      expect(extensions.installFromWebStore).not.toHaveBeenCalled();
    });

    test('rejects a sender outside the store', async () => {
      expect(await approve(makeEvent('https://evil.test/'))).toEqual({
        value: 'unknown_error',
        error: 'Web Store APIs are only available on the Chrome Web Store',
      });
    });

    test('rejects a request without a sender frame', async () => {
      const event = { sender: { id: 7, session: defaultSession }, senderFrame: null };
      expect(await approve(event as unknown as IpcMainInvokeEvent)).toMatchObject({
        value: 'unknown_error',
      });
    });

    test('rejects the private partition', async () => {
      expect(await approve(makeEvent(STORE_URL, privateSession))).toEqual({
        value: 'blocked_by_policy',
        error: 'Extensions cannot be installed from a private tab',
      });
    });

    test('rejects sessions that do not support extensions', async () => {
      expect(await approve(makeEvent(STORE_URL, internalSession))).toEqual({
        value: 'blocked_by_policy',
        error: 'Extensions cannot be installed in this session',
      });
    });

    test.each([undefined, null, 'x', { id: 'not-an-id', manifest: MANIFEST }])(
      'rejects invalid details %s',
      async (details) => {
        expect(await webstore.beginInstall(makeEvent(), details)).toEqual({
          value: 'invalid_id',
          error: 'Invalid extension id',
        });
      },
    );

    test.each(['{', '[]', 42, undefined])('rejects an invalid manifest %s', async (manifest) => {
      expect(await webstore.beginInstall(makeEvent(), { id: ID, manifest })).toEqual({
        value: 'manifest_error',
        error: 'Invalid manifest',
      });
    });

    test('rejects an already installed extension', async () => {
      installed[ID] = makeExtension();
      expect(await approve()).toEqual({
        value: 'already_installed',
        error: 'This item is already installed',
      });
    });

    test('returns user_cancelled when the confirmation is declined', async () => {
      const confirm = vi.spyOn(webstore, 'confirmInstall').mockResolvedValue(false);
      expect(await approve()).toEqual({ value: 'user_cancelled', error: 'User cancelled install' });
      expect(confirm).toHaveBeenCalledWith(
        { manifest_version: 3, name: 'Sample', version: '1.0.0' },
        ID,
        expect.objectContaining({ id: 7 }),
      );
      expect(await webstore.completeInstall(makeEvent(), ID)).toMatchObject({
        value: 'unknown_error',
      });
      expect(extensions.installFromWebStore).not.toHaveBeenCalled();
    });
  });

  describe('completeInstall', () => {
    test('installs an approved extension and resolves without a value', async () => {
      await approve();
      expect(await webstore.completeInstall(makeEvent(), ID)).toEqual({});
      expect(extensions.installFromWebStore).toHaveBeenCalledTimes(1);
      expect(extensions.installFromWebStore).toHaveBeenCalledWith(ID);
    });

    test('requires a prior approval from the same sender', async () => {
      await approve(makeEvent(STORE_URL, defaultSession, 1));
      expect(await webstore.completeInstall(makeEvent(STORE_URL, defaultSession, 2), ID)).toEqual({
        value: 'unknown_error',
        error: 'No pending install for this extension',
      });
      expect(extensions.installFromWebStore).not.toHaveBeenCalled();
    });

    test('consumes the approval', async () => {
      await approve();
      await webstore.completeInstall(makeEvent(), ID);
      expect(await webstore.completeInstall(makeEvent(), ID)).toMatchObject({
        value: 'unknown_error',
      });
      expect(extensions.installFromWebStore).toHaveBeenCalledTimes(1);
    });

    test('rejects a non-store sender and installs nothing', async () => {
      await approve();
      expect(await webstore.completeInstall(makeEvent('https://evil.test/'), ID)).toMatchObject({
        value: 'unknown_error',
      });
      expect(extensions.installFromWebStore).not.toHaveBeenCalled();
    });

    test('rejects the private partition and installs nothing', async () => {
      await approve(makeEvent(STORE_URL, privateSession));
      expect(await webstore.completeInstall(makeEvent(STORE_URL, privateSession), ID)).toEqual({
        value: 'blocked_by_policy',
        error: 'Extensions cannot be installed from a private tab',
      });
      expect(extensions.installFromWebStore).not.toHaveBeenCalled();
    });

    test('rejects an invalid id and installs nothing', async () => {
      expect(await webstore.completeInstall(makeEvent(), 'nope')).toEqual({
        value: 'invalid_id',
        error: 'Invalid extension id',
      });
      expect(extensions.installFromWebStore).not.toHaveBeenCalled();
    });

    test('maps install errors to a failure result', async () => {
      extensions.installFromWebStore.mockRejectedValueOnce(new Error('CRX id mismatch'));
      await approve();
      expect(await webstore.completeInstall(makeEvent(), ID)).toEqual({
        value: 'invalid_id',
        error: 'CRX id mismatch',
      });
    });
  });

  describe('getExtensionStatus', () => {
    test('maps not installed, enabled and disabled', async () => {
      expect(await webstore.getExtensionStatus(makeEvent(), ID)).toEqual({ value: 'installable' });
      installed[ID] = makeExtension({ enabled: true });
      expect(await webstore.getExtensionStatus(makeEvent(), ID)).toEqual({ value: 'enabled' });
      installed[ID] = makeExtension({ enabled: false });
      expect(await webstore.getExtensionStatus(makeEvent(), ID)).toEqual({ value: 'disabled' });
    });

    test('rejects invalid ids and foreign senders', async () => {
      expect(await webstore.getExtensionStatus(makeEvent(), 'x')).toEqual({
        error: 'Invalid extension id',
      });
      expect(await webstore.getExtensionStatus(makeEvent('https://evil.test/'), ID)).toEqual({
        error: 'Web Store APIs are only available on the Chrome Web Store',
      });
    });
  });

  describe('management', () => {
    test('lists and gets installed extensions for store senders only', async () => {
      installed[ID] = makeExtension();
      const all = await webstore.getAll(makeEvent());
      expect(all.value).toEqual([expect.objectContaining({ id: ID, enabled: true })]);
      expect(await webstore.get(makeEvent(), ID)).toEqual({
        value: expect.objectContaining({ id: ID, name: 'Sample' }),
      });
      expect(await webstore.get(makeEvent(), 'b'.repeat(32))).toEqual({
        error: `Failed to find extension with id ${'b'.repeat(32)}.`,
      });
      expect(await webstore.getAll(makeEvent('https://evil.test/'))).toEqual({
        error: 'Web Store APIs are only available on the Chrome Web Store',
      });
    });
  });

  describe('management.uninstall', () => {
    test.each([
      ['a non-store sender', makeEvent('https://evil.test/'), ID],
      ['the private partition', makeEvent(STORE_URL, privateSession), ID],
      ['a session without extensions', makeEvent(STORE_URL, internalSession), ID],
    ])('rejects %s and changes nothing', async (_name, event, id) => {
      installed[ID] = makeExtension();
      const result = await webstore.uninstall(event, id, { showConfirmDialog: true });
      expect(result.error).toEqual(expect.any(String));
      expect(result.value).toBeUndefined();
      expect(confirmUninstall).not.toHaveBeenCalled();
      expect(extensions.uninstall).not.toHaveBeenCalled();
      expect(installed[ID]).toBeDefined();
    });

    test('rejects an invalid id', async () => {
      expect(await webstore.uninstall(makeEvent(), '../x', {})).toEqual({
        error: 'Invalid extension id',
      });
      expect(confirmUninstall).not.toHaveBeenCalled();
      expect(extensions.uninstall).not.toHaveBeenCalled();
    });

    test('rejects an unknown extension', async () => {
      expect(await webstore.uninstall(makeEvent(), ID, {})).toEqual({
        error: `Failed to find extension with id ${ID}.`,
      });
      expect(confirmUninstall).not.toHaveBeenCalled();
    });

    test('a cancelled confirmation uninstalls nothing', async () => {
      installed[ID] = makeExtension();
      confirmUninstall.mockResolvedValueOnce(false);
      expect(await webstore.uninstall(makeEvent(), ID, { showConfirmDialog: true })).toEqual({
        error: 'User cancelled uninstall',
      });
      expect(confirmUninstall).toHaveBeenCalledWith(
        installed[ID],
        expect.objectContaining({ id: 7 }),
      );
      expect(extensions.uninstall).not.toHaveBeenCalled();
      expect(installed[ID]).toBeDefined();
    });

    test('always confirms, even without showConfirmDialog', async () => {
      installed[ID] = makeExtension();
      expect(await webstore.uninstall(makeEvent(), ID)).toEqual({});
      expect(confirmUninstall).toHaveBeenCalledTimes(1);
      expect(extensions.uninstall).toHaveBeenCalledWith(ID);
    });

    test('reports an uninstall failure', async () => {
      installed[ID] = makeExtension();
      extensions.uninstall.mockRejectedValueOnce(new Error('busy'));
      expect(await webstore.uninstall(makeEvent(), ID, {})).toEqual({ error: 'busy' });
    });
  });

  describe('management.setEnabled', () => {
    test.each([
      ['a non-store sender', makeEvent('https://evil.test/')],
      ['the private partition', makeEvent(STORE_URL, privateSession)],
      ['a session without extensions', makeEvent(STORE_URL, internalSession)],
    ])('rejects %s', async (_name, event) => {
      installed[ID] = makeExtension({ enabled: true });
      expect((await webstore.setEnabled(event, ID, false)).error).toEqual(expect.any(String));
      expect(extensions.toggle).not.toHaveBeenCalled();
    });

    test('rejects invalid input and unknown extensions', async () => {
      installed[ID] = makeExtension({ enabled: true });
      expect(await webstore.setEnabled(makeEvent(), 'x', false)).toEqual({
        error: 'Invalid extension id',
      });
      expect(await webstore.setEnabled(makeEvent(), ID, 'no')).toEqual({
        error: 'Invalid enabled value',
      });
      expect(await webstore.setEnabled(makeEvent(), 'b'.repeat(32), false)).toEqual({
        error: `Failed to find extension with id ${'b'.repeat(32)}.`,
      });
      expect(extensions.toggle).not.toHaveBeenCalled();
    });

    test('toggles only when the state changes', async () => {
      installed[ID] = makeExtension({ enabled: true });
      expect(await webstore.setEnabled(makeEvent(), ID, true)).toEqual({});
      expect(extensions.toggle).not.toHaveBeenCalled();
      expect(await webstore.setEnabled(makeEvent(), ID, false)).toEqual({});
      expect(extensions.toggle).toHaveBeenCalledWith(ID);
      expect(installed[ID].enabled).toBe(false);
    });
  });

  describe('management events', () => {
    function frame(url: string) {
      return { url, send: vi.fn() };
    }

    test('broadcasts only to Web Store frames in extension sessions', () => {
      const store = frame(STORE_URL);
      const storeSub = frame('https://chrome.google.com/webstore/detail/x');
      const other = frame('https://example.com/');
      const privateStore = frame(STORE_URL);
      const internalStore = frame(STORE_URL);
      targets = [
        { session: defaultSession, frames: [other, store, storeSub] },
        { session: privateSession, frames: [privateStore] },
        { session: internalSession, frames: [internalStore] },
      ];
      const channel = new EventEmitter();
      webstore.watch(channel);

      installed[ID] = makeExtension({ enabled: true });
      channel.emit('extensions:installed', ID);
      installed[ID] = makeExtension({ enabled: false });
      channel.emit('extensions:toggled', ID, false);
      installed[ID] = makeExtension({ enabled: true });
      channel.emit('extensions:toggled', ID, true);
      delete installed[ID];
      channel.emit('extensions:uninstalled', ID);

      const expected = [
        [WEBSTORE_EVENT_CHANNEL, 'management.onInstalled', expect.objectContaining({ id: ID })],
        [
          WEBSTORE_EVENT_CHANNEL,
          'management.onDisabled',
          expect.objectContaining({ id: ID, enabled: false }),
        ],
        [
          WEBSTORE_EVENT_CHANNEL,
          'management.onEnabled',
          expect.objectContaining({ id: ID, enabled: true }),
        ],
        [WEBSTORE_EVENT_CHANNEL, 'management.onUninstalled', ID],
      ];
      expect(store.send.mock.calls).toEqual(expected);
      expect(storeSub.send.mock.calls).toEqual(expected);
      expect(other.send).not.toHaveBeenCalled();
      expect(privateStore.send).not.toHaveBeenCalled();
      expect(internalStore.send).not.toHaveBeenCalled();
    });

    test('a failing frame does not stop the broadcast', () => {
      const broken = frame(STORE_URL);
      broken.send.mockImplementation(() => {
        throw new Error('disposed');
      });
      const store = frame(STORE_URL);
      targets = [{ session: defaultSession, frames: [broken, store] }];
      const channel = new EventEmitter();
      webstore.watch(channel);

      channel.emit('extensions:uninstalled', ID);

      expect(store.send).toHaveBeenCalledWith(
        WEBSTORE_EVENT_CHANNEL,
        'management.onUninstalled',
        ID,
      );
    });

    test('skips install and toggle events for unknown extensions', () => {
      const store = frame(STORE_URL);
      targets = [{ session: defaultSession, frames: [store] }];
      const channel = new EventEmitter();
      webstore.watch(channel);

      channel.emit('extensions:installed', ID);
      channel.emit('extensions:toggled', ID, true);

      expect(store.send).not.toHaveBeenCalled();
    });
  });
});
