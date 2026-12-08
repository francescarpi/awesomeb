import { afterEach, describe, expect, test, vi } from 'vitest';
import { dialog, type WebContents } from 'electron';
import { EventEmitter } from 'events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { initI18n } from '~/i18n';
import { createWebStoreHost } from './host';
import { InstallPrompts } from './prompt';
import type { IExtension } from '~/types';

const extension = {
  id: 'abcdefghijklmnopabcdefghijklmnop',
  manifest: { manifest_version: 3, name: 'Vimium', version: '1.0.0' },
  manifestPath: '/tmp/ext',
  enabled: true,
  source: 'webstore',
} as IExtension;

describe('createWebStoreHost', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('asks on the owning window and confirms only on the first button', async () => {
    const bw = { id: 'window' };
    const browser = { getTabByWebContentsId: vi.fn(() => ({ window: { bw } }) as never) };
    const show = vi
      .spyOn(dialog, 'showMessageBox')
      .mockResolvedValueOnce({ response: 0 } as never)
      .mockResolvedValueOnce({ response: 1 } as never);
    const host = createWebStoreHost(browser, () => []);
    const sender = { id: 7 } as WebContents;

    expect(await host.confirmUninstall(extension, sender)).toBe(true);
    expect(await host.confirmUninstall(extension, sender)).toBe(false);

    expect(browser.getTabByWebContentsId).toHaveBeenCalledWith(7);
    expect(show).toHaveBeenCalledWith(
      bw,
      expect.objectContaining({ type: 'question', defaultId: 1, cancelId: 1 }),
    );
    expect(show.mock.calls[0] as unknown[]).toEqual([
      bw,
      expect.objectContaining({ buttons: [expect.any(String), expect.any(String)] }),
    ]);
  });

  test('names the extension with its localized manifest name', async () => {
    await initI18n();
    const dir = mkdtempSync(path.join(tmpdir(), 'ab-host-msg-'));
    try {
      mkdirSync(path.join(dir, '_locales', 'en'), { recursive: true });
      writeFileSync(
        path.join(dir, '_locales', 'en', 'messages.json'),
        JSON.stringify({ extName: { message: 'Localized Vimium' } }),
      );
      const show = vi
        .spyOn(dialog, 'showMessageBox')
        .mockResolvedValueOnce({ response: 1 } as never);
      const host = createWebStoreHost({ getTabByWebContentsId: () => null }, () => []);
      const localizable = {
        ...extension,
        manifestPath: dir,
        manifest: { ...extension.manifest, name: '__MSG_extName__' },
      } as IExtension;

      await host.confirmUninstall(localizable, { id: 9 } as WebContents);

      const [options] = show.mock.calls[0] as unknown as [{ message: string }];
      expect(options.message).toContain('Localized Vimium');
      expect(options.message).not.toContain('__MSG_');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('falls back to an unowned dialog when the sender is not a tab', async () => {
    const show = vi.spyOn(dialog, 'showMessageBox').mockResolvedValueOnce({ response: 1 } as never);
    const host = createWebStoreHost({ getTabByWebContentsId: () => null }, () => []);

    expect(await host.confirmUninstall(extension, { id: 9 } as WebContents)).toBe(false);
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ type: 'question' }));
  });

  test('confirms an install with a modal in the window owning the tab', async () => {
    const modalWindow = new EventEmitter();
    const window = {
      id: 3,
      modal: {
        open: vi.fn(() => ({ wcId: 50, bw: modalWindow })),
        close: vi.fn(),
        id: 50,
      },
    };
    const browser = { getTabByWebContentsId: vi.fn(() => ({ window }) as never) };
    const prompts = new InstallPrompts();
    const host = createWebStoreHost(browser, () => [], prompts);
    const sender = Object.assign(new EventEmitter(), { id: 7, isDestroyed: () => false });

    const answer = host.confirmInstall(
      {
        id: extension.id,
        manifest: { name: 'Vimium', host_permissions: ['<all_urls>'] },
        localizedName: 'Vimium',
      },
      sender as unknown as WebContents,
    );

    expect(browser.getTabByWebContentsId).toHaveBeenCalledWith(7);
    expect(window.modal.open).toHaveBeenCalledWith('webstore-install', {});
    expect(host.installPrompt(3, 50)).toMatchObject({
      id: extension.id,
      name: 'Vimium',
      permissions: [expect.any(String)],
    });
    expect(host.respondInstallPrompt(3, 50, true)).toBe(true);
    await expect(answer).resolves.toBe(true);
  });

  test('cancels an install when the sender is not a tab', async () => {
    const host = createWebStoreHost({ getTabByWebContentsId: () => null }, () => []);
    const sender = Object.assign(new EventEmitter(), { id: 9, isDestroyed: () => false });

    await expect(
      host.confirmInstall(
        { id: extension.id, manifest: { name: 'Vimium' } },
        sender as unknown as WebContents,
      ),
    ).resolves.toBe(false);
  });

  test('lists frames of live web contents only', () => {
    const frames = [{ url: 'https://chromewebstore.google.com/', send: vi.fn() }];
    const session = { name: 'default' };
    const live = {
      id: 1,
      isDestroyed: () => false,
      session,
      mainFrame: { framesInSubtree: frames },
    };
    const destroyed = { id: 2, isDestroyed: () => true };
    const broken = {
      id: 3,
      isDestroyed: () => false,
      session,
      get mainFrame(): never {
        throw new Error('gone');
      },
    };
    const host = createWebStoreHost(
      { getTabByWebContentsId: () => null },
      () => [live, destroyed, broken] as unknown as WebContents[],
    );

    expect(host.targets()).toEqual([{ session, frames }]);
  });
});
