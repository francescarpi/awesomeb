import { beforeEach, describe, expect, test, vi } from 'vitest';
import { EventEmitter } from 'events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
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

function makeSender(senderId = 7, session: object = defaultSession) {
  return Object.assign(new EventEmitter(), { id: senderId, session });
}

function makeEvent(
  url = STORE_URL,
  session: object = defaultSession,
  senderId = 7,
  sender = makeSender(senderId, session),
) {
  return { sender, senderFrame: { url } } as unknown as IpcMainInvokeEvent;
}

const CONFIRMED = { manifest_version: 3, name: 'Sample', version: '1.0.0' };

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
  let confirmSetEnabled: ReturnType<typeof vi.fn<IWebStoreHost['confirmSetEnabled']>>;
  let confirmInstall: ReturnType<typeof vi.fn<IWebStoreHost['confirmInstall']>>;
  let installPrompt: ReturnType<typeof vi.fn<IWebStoreHost['installPrompt']>>;
  let respondInstallPrompt: ReturnType<typeof vi.fn<IWebStoreHost['respondInstallPrompt']>>;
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
      toggle: vi.fn((id: string, options: { enabled?: boolean } = {}) => {
        if (options.enabled === installed[id].enabled) return installed[id];
        installed[id] = { ...installed[id], enabled: !installed[id].enabled };
        return installed[id];
      }),
    };
    confirmUninstall = vi.fn<IWebStoreHost['confirmUninstall']>(async () => true);
    confirmSetEnabled = vi.fn<IWebStoreHost['confirmSetEnabled']>(async () => true);
    confirmInstall = vi.fn<IWebStoreHost['confirmInstall']>(async () => true);
    installPrompt = vi.fn<IWebStoreHost['installPrompt']>(() => null);
    respondInstallPrompt = vi.fn<IWebStoreHost['respondInstallPrompt']>(() => false);
    targets = [];
    webstore = new WebStore(
      extensions,
      {
        isPrivateSession: (ses) => ses === privateSession,
        isExtensionSession: (ses) => ses === defaultSession,
      },
      {
        confirmUninstall,
        confirmSetEnabled,
        confirmInstall,
        installPrompt,
        respondInstallPrompt,
        targets: () => targets,
      },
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
      confirmInstall.mockResolvedValue(false);
      expect(await approve()).toEqual({ value: 'user_cancelled', error: 'User cancelled install' });
      expect(confirmInstall).toHaveBeenCalledWith(
        {
          id: ID,
          manifest: { manifest_version: 3, name: 'Sample', version: '1.0.0' },
          localizedName: undefined,
          iconUrl: undefined,
        },
        expect.objectContaining({ id: 7 }),
      );
      expect(await webstore.completeInstall(makeEvent(), ID)).toMatchObject({
        value: 'unknown_error',
      });
      expect(extensions.installFromWebStore).not.toHaveBeenCalled();
      expect(installed).toEqual({});
    });

    test('asks for confirmation with the store-provided name and icon', async () => {
      await webstore.beginInstall(makeEvent(), {
        id: ID,
        manifest: MANIFEST,
        localizedName: 'Sample Localized',
        iconUrl: 'https://lh3.googleusercontent.com/icon',
      });
      expect(confirmInstall).toHaveBeenCalledWith(
        expect.objectContaining({
          id: ID,
          localizedName: 'Sample Localized',
          iconUrl: 'https://lh3.googleusercontent.com/icon',
        }),
        expect.objectContaining({ id: 7 }),
      );
    });

    test('an accepted confirmation lets the install proceed', async () => {
      expect(await approve()).toEqual({ value: '' });
      expect(confirmInstall).toHaveBeenCalledTimes(1);
      expect(await webstore.completeInstall(makeEvent(), ID)).toEqual({});
      expect(extensions.installFromWebStore).toHaveBeenCalledWith(ID, CONFIRMED, {
        requireAbsent: true,
      });
    });

    test('a failing confirmation is treated as cancelled', async () => {
      confirmInstall.mockRejectedValueOnce(new Error('no window'));
      expect(await approve()).toEqual({ value: 'user_cancelled', error: 'User cancelled install' });
      expect(await webstore.completeInstall(makeEvent(), ID)).toMatchObject({
        value: 'unknown_error',
      });
      expect(extensions.installFromWebStore).not.toHaveBeenCalled();
    });

    test('rejects a second request from the same sender while one is pending', async () => {
      let answer: (accepted: boolean) => void = () => {};
      confirmInstall.mockImplementationOnce(
        () => new Promise<boolean>((resolve) => (answer = resolve)),
      );
      const first = approve();
      const otherId = 'b'.repeat(32);

      expect(await webstore.beginInstall(makeEvent(), { id: otherId, manifest: MANIFEST })).toEqual(
        { value: 'install_in_progress', error: 'An install is already in progress' },
      );
      expect(confirmInstall).toHaveBeenCalledTimes(1);

      answer(false);
      expect(await first).toMatchObject({ value: 'user_cancelled' });
      expect(await approve()).toEqual({ value: '' });
      expect(confirmInstall).toHaveBeenCalledTimes(2);
      expect(extensions.installFromWebStore).not.toHaveBeenCalled();
    });

    test('the pending guard is released when the confirmation fails', async () => {
      confirmInstall.mockRejectedValueOnce(new Error('boom'));
      await approve();
      expect(await approve()).toEqual({ value: '' });
    });

    test('different senders confirm independently', async () => {
      let answer: (accepted: boolean) => void = () => {};
      confirmInstall.mockImplementationOnce(
        () => new Promise<boolean>((resolve) => (answer = resolve)),
      );
      const first = approve(makeEvent(STORE_URL, defaultSession, 1));
      expect(await approve(makeEvent(STORE_URL, defaultSession, 2))).toEqual({ value: '' });
      answer(true);
      expect(await first).toEqual({ value: '' });
    });
  });

  describe('install prompt', () => {
    test('delegates reading and answering to the host', () => {
      const prompt = {
        id: ID,
        name: 'Sample',
        iconUrl: null,
        permissions: [],
        optionalPermissions: [],
      };
      installPrompt.mockReturnValueOnce(prompt);
      respondInstallPrompt.mockReturnValueOnce(true);

      expect(webstore.installPrompt(1, 100)).toBe(prompt);
      expect(installPrompt).toHaveBeenCalledWith(1, 100);
      expect(webstore.respondInstallPrompt(1, 100, true)).toBe(true);
      expect(respondInstallPrompt).toHaveBeenCalledWith(1, 100, true);
    });
  });

  describe('completeInstall', () => {
    test('installs an approved extension and resolves without a value', async () => {
      await approve();
      expect(await webstore.completeInstall(makeEvent(), ID)).toEqual({});
      expect(extensions.installFromWebStore).toHaveBeenCalledTimes(1);
      expect(extensions.installFromWebStore).toHaveBeenCalledWith(ID, CONFIRMED, {
        requireAbsent: true,
      });
    });

    test('an extension installed meanwhile reports already_installed', async () => {
      extensions.installFromWebStore.mockRejectedValueOnce(
        new Error(`Extension ${ID} is already installed`),
      );
      await approve();
      expect(await webstore.completeInstall(makeEvent(), ID)).toEqual({
        value: 'already_installed',
        error: `Extension ${ID} is already installed`,
      });
    });

    test('installs with the manifest that was confirmed', async () => {
      const confirmed = { ...CONFIRMED, permissions: ['history'] };
      await webstore.beginInstall(makeEvent(), { id: ID, manifest: JSON.stringify(confirmed) });
      await webstore.completeInstall(makeEvent(), ID);
      expect(extensions.installFromWebStore).toHaveBeenCalledWith(ID, confirmed, {
        requireAbsent: true,
      });
    });

    test('a CRX that does not match the confirmation reports manifest_error', async () => {
      extensions.installFromWebStore.mockRejectedValueOnce(
        new Error('Extension manifest does not match the confirmed install'),
      );
      await approve();
      expect(await webstore.completeInstall(makeEvent(), ID)).toEqual({
        value: 'manifest_error',
        error: 'Extension manifest does not match the confirmed install',
      });
    });

    describe('approval lifetime', () => {
      const noPending = { value: 'unknown_error', error: 'No pending install for this extension' };

      test('a main-frame navigation of the sender drops the approval', async () => {
        const sender = makeSender();
        await approve(makeEvent(STORE_URL, defaultSession, 7, sender));
        sender.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
        expect(await webstore.completeInstall(makeEvent(), ID)).toEqual(noPending);
        expect(extensions.installFromWebStore).not.toHaveBeenCalled();
        expect(sender.listenerCount('did-start-navigation')).toBe(0);
      });

      test.each([
        ['same-document', { isMainFrame: true, isSameDocument: true }],
        ['subframe', { isMainFrame: false, isSameDocument: false }],
      ])('a %s navigation keeps the approval', async (_name, details) => {
        const sender = makeSender();
        await approve(makeEvent(STORE_URL, defaultSession, 7, sender));
        sender.emit('did-start-navigation', details);
        expect(await webstore.completeInstall(makeEvent(), ID)).toEqual({});
        expect(sender.listenerCount('did-start-navigation')).toBe(0);
      });

      test('an unconsumed approval expires after five minutes', async () => {
        vi.useFakeTimers();
        try {
          const sender = makeSender();
          await approve(makeEvent(STORE_URL, defaultSession, 7, sender));
          vi.advanceTimersByTime(5 * 60 * 1000 - 1);
          await approve(makeEvent(STORE_URL, defaultSession, 8));
          expect(
            await webstore.completeInstall(makeEvent(STORE_URL, defaultSession, 8), ID),
          ).toEqual({});
          vi.advanceTimersByTime(1);
          expect(await webstore.completeInstall(makeEvent(), ID)).toEqual(noPending);
          expect(sender.listenerCount('did-start-navigation')).toBe(0);
        } finally {
          vi.useRealTimers();
        }
      });

      test('a consumed approval clears its timer', async () => {
        vi.useFakeTimers();
        try {
          await approve();
          await webstore.completeInstall(makeEvent(), ID);
          expect(vi.getTimerCount()).toBe(0);
        } finally {
          vi.useRealTimers();
        }
      });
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

    test('resolves localized manifest strings from the extension folder', async () => {
      const dir = mkdtempSync(path.join(tmpdir(), 'ab-webstore-msg-'));
      try {
        mkdirSync(path.join(dir, '_locales', 'en'), { recursive: true });
        writeFileSync(
          path.join(dir, '_locales', 'en', 'messages.json'),
          JSON.stringify({ appName: { message: 'Vimium' }, appDesc: { message: 'Keys' } }),
        );
        installed[ID] = makeExtension({
          manifestPath: dir,
          manifest: {
            manifest_version: 3,
            name: '__MSG_appName__',
            description: '__MSG_appDesc__',
            version: '1.0.0',
          },
        });

        expect((await webstore.getAll(makeEvent())).value).toEqual([
          expect.objectContaining({ name: 'Vimium', shortName: 'Vimium', description: 'Keys' }),
        ]);
        expect((await webstore.get(makeEvent(), ID)).value).toMatchObject({ name: 'Vimium' });
        expect(installed[ID].manifest.name).toBe('__MSG_appName__');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('hides extensions that were not installed from the store', async () => {
      const localId = 'c'.repeat(32);
      installed[ID] = makeExtension();
      installed[localId] = makeExtension({ id: localId, source: 'unpacked' });
      installed['local-folder'] = makeExtension({ id: 'local-folder', source: 'unpacked' });

      expect((await webstore.getAll(makeEvent())).value).toEqual([
        expect.objectContaining({ id: ID }),
      ]);
      expect(await webstore.get(makeEvent(), localId)).toEqual({
        error: `Failed to find extension with id ${localId}.`,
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
      expect(extensions.uninstall).toHaveBeenCalledWith(ID, {
        expectSource: 'webstore',
        expectManifestPath: '/tmp/manifest.json',
      });
    });

    test('passes the confirmed install even if the entry changes during confirmation', async () => {
      installed[ID] = makeExtension();
      confirmUninstall.mockImplementationOnce(async () => {
        installed[ID] = makeExtension({ source: 'unpacked', manifestPath: '/tmp/manual.json' });
        return true;
      });
      await webstore.uninstall(makeEvent(), ID, {});
      expect(extensions.uninstall).toHaveBeenCalledWith(ID, {
        expectSource: 'webstore',
        expectManifestPath: '/tmp/manifest.json',
      });
    });

    test('maps a changed target to a not-found error', async () => {
      installed[ID] = makeExtension();
      extensions.uninstall.mockRejectedValueOnce(
        new Error(`Extension ${ID} changed before it could be uninstalled`),
      );
      expect(await webstore.uninstall(makeEvent(), ID, {})).toEqual({
        error: `Failed to find extension with id ${ID}.`,
      });
    });

    test('refuses extensions not installed from the store and changes nothing', async () => {
      installed[ID] = makeExtension({ source: 'unpacked' });
      expect(await webstore.uninstall(makeEvent(), ID, { showConfirmDialog: true })).toEqual({
        error: `Failed to find extension with id ${ID}.`,
      });
      expect(confirmUninstall).not.toHaveBeenCalled();
      expect(extensions.uninstall).not.toHaveBeenCalled();
      expect(installed[ID]).toBeDefined();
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

    test('refuses extensions not installed from the store and changes nothing', async () => {
      installed[ID] = makeExtension({ enabled: true, source: 'unpacked' });
      expect(await webstore.setEnabled(makeEvent(), ID, false)).toEqual({
        error: `Failed to find extension with id ${ID}.`,
      });
      expect(extensions.toggle).not.toHaveBeenCalled();
      expect(installed[ID].enabled).toBe(true);
    });

    test('reports a toggle that is refused while installing', async () => {
      installed[ID] = makeExtension({ enabled: true });
      extensions.toggle.mockImplementationOnce(() => {
        throw new Error(`Extension ${ID} is being installed`);
      });
      expect(await webstore.setEnabled(makeEvent(), ID, false)).toEqual({
        error: `Extension ${ID} is being installed`,
      });
      expect(installed[ID].enabled).toBe(true);
    });

    test('toggles only when the state changes', async () => {
      installed[ID] = makeExtension({ enabled: true });
      expect(await webstore.setEnabled(makeEvent(), ID, true)).toEqual({});
      expect(extensions.toggle).not.toHaveBeenCalled();
      expect(confirmSetEnabled).not.toHaveBeenCalled();
      expect(await webstore.setEnabled(makeEvent(), ID, false)).toEqual({});
      expect(extensions.toggle).toHaveBeenCalledWith(ID, {
        enabled: false,
        expectSource: 'webstore',
        expectManifestPath: '/tmp/manifest.json',
      });
      expect(installed[ID].enabled).toBe(false);
    });

    test('passes the confirmed install even if the entry changes during confirmation', async () => {
      installed[ID] = makeExtension({ enabled: true });
      confirmSetEnabled.mockImplementationOnce(async () => {
        installed[ID] = makeExtension({ enabled: true, manifestPath: '/tmp/updated.json' });
        return true;
      });
      extensions.toggle.mockImplementationOnce(() => {
        throw new Error(`Extension ${ID} changed before it could be enabled or disabled`);
      });
      expect(await webstore.setEnabled(makeEvent(), ID, false)).toEqual({
        error: `Failed to find extension with id ${ID}.`,
      });
      expect(extensions.toggle).toHaveBeenCalledWith(ID, {
        enabled: false,
        expectSource: 'webstore',
        expectManifestPath: '/tmp/manifest.json',
      });
      expect(installed[ID].enabled).toBe(true);
    });

    test('an extension removed during confirmation is reported as not found', async () => {
      installed[ID] = makeExtension({ enabled: true });
      extensions.toggle.mockImplementationOnce(() => null);
      expect(await webstore.setEnabled(makeEvent(), ID, false)).toEqual({
        error: `Failed to find extension with id ${ID}.`,
      });
    });

    test.each([true, false])('asks for confirmation before setting enabled %s', async (enabled) => {
      installed[ID] = makeExtension({ enabled: !enabled });
      const extension = installed[ID];
      expect(await webstore.setEnabled(makeEvent(), ID, enabled)).toEqual({});
      expect(confirmSetEnabled).toHaveBeenCalledWith(
        extension,
        enabled,
        expect.objectContaining({ id: 7 }),
      );
      expect(extensions.toggle).toHaveBeenCalledTimes(1);
      expect(installed[ID].enabled).toBe(enabled);
    });

    test.each([
      [true, 'User cancelled enable'],
      [false, 'User cancelled disable'],
    ])('a cancelled confirmation to set enabled %s changes nothing', async (enabled, error) => {
      installed[ID] = makeExtension({ enabled: !enabled });
      confirmSetEnabled.mockResolvedValueOnce(false);
      expect(await webstore.setEnabled(makeEvent(), ID, enabled)).toEqual({ error });
      expect(extensions.toggle).not.toHaveBeenCalled();
      expect(installed[ID].enabled).toBe(!enabled);
    });

    test('a failing confirmation reports the error and changes nothing', async () => {
      installed[ID] = makeExtension({ enabled: true });
      confirmSetEnabled.mockRejectedValueOnce(new Error('dialog failed'));
      expect(await webstore.setEnabled(makeEvent(), ID, false)).toEqual({
        error: 'dialog failed',
      });
      expect(extensions.toggle).not.toHaveBeenCalled();
      expect(installed[ID].enabled).toBe(true);
    });

    test('a state already reached while confirming is not toggled back', async () => {
      installed[ID] = makeExtension({ enabled: true });
      confirmSetEnabled.mockImplementationOnce(async () => {
        installed[ID] = { ...installed[ID], enabled: false };
        return true;
      });
      expect(await webstore.setEnabled(makeEvent(), ID, false)).toEqual({});
      expect(extensions.toggle).toHaveBeenCalledWith(
        ID,
        expect.objectContaining({ enabled: false }),
      );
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
      channel.emit('extensions:uninstalled', ID, 'webstore');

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

      channel.emit('extensions:uninstalled', ID, 'webstore');

      expect(store.send).toHaveBeenCalledWith(
        WEBSTORE_EVENT_CHANNEL,
        'management.onUninstalled',
        ID,
      );
    });

    test('does not announce toggles of extensions not installed from the store', () => {
      const store = frame(STORE_URL);
      targets = [{ session: defaultSession, frames: [store] }];
      const channel = new EventEmitter();
      webstore.watch(channel);

      installed[ID] = makeExtension({ source: 'unpacked' });
      channel.emit('extensions:installed', ID);
      channel.emit('extensions:toggled', ID, true);

      expect(store.send).not.toHaveBeenCalled();
    });

    test('does not announce removals of extensions not installed from the store', () => {
      const store = frame(STORE_URL);
      targets = [{ session: defaultSession, frames: [store] }];
      const channel = new EventEmitter();
      webstore.watch(channel);

      channel.emit('extensions:uninstalled', 'c'.repeat(32), 'unpacked');
      channel.emit('extensions:uninstalled', 'local-folder', 'unpacked');
      channel.emit('extensions:uninstalled', ID);

      expect(store.send).not.toHaveBeenCalled();
    });

    test('event payloads carry the localized manifest strings', () => {
      const dir = mkdtempSync(path.join(tmpdir(), 'ab-webstore-event-msg-'));
      try {
        mkdirSync(path.join(dir, '_locales', 'en'), { recursive: true });
        writeFileSync(
          path.join(dir, '_locales', 'en', 'messages.json'),
          JSON.stringify({ appName: { message: 'Vimium' }, appDesc: { message: 'Keys' } }),
        );
        const store = frame(STORE_URL);
        targets = [{ session: defaultSession, frames: [store] }];
        const channel = new EventEmitter();
        webstore.watch(channel);
        const manifest = {
          manifest_version: 3,
          name: '__MSG_appName__',
          description: '__MSG_appDesc__',
          version: '1.0.0',
        };

        installed[ID] = makeExtension({ manifestPath: dir, manifest, enabled: true });
        channel.emit('extensions:installed', ID);
        installed[ID] = makeExtension({ manifestPath: dir, manifest, enabled: false });
        channel.emit('extensions:toggled', ID, false);
        installed[ID] = makeExtension({ manifestPath: dir, manifest, enabled: true });
        channel.emit('extensions:toggled', ID, true);

        const localized = expect.objectContaining({
          name: 'Vimium',
          shortName: 'Vimium',
          description: 'Keys',
        });
        expect(store.send.mock.calls).toEqual([
          [WEBSTORE_EVENT_CHANNEL, 'management.onInstalled', localized],
          [WEBSTORE_EVENT_CHANNEL, 'management.onDisabled', localized],
          [WEBSTORE_EVENT_CHANNEL, 'management.onEnabled', localized],
        ]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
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
