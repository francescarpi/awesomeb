import { afterEach, describe, expect, test, vi } from 'vitest';
import { dialog, type WebContents } from 'electron';
import { createWebStoreHost } from './host';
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

  test('falls back to an unowned dialog when the sender is not a tab', async () => {
    const show = vi.spyOn(dialog, 'showMessageBox').mockResolvedValueOnce({ response: 1 } as never);
    const host = createWebStoreHost({ getTabByWebContentsId: () => null }, () => []);

    expect(await host.confirmUninstall(extension, { id: 9 } as WebContents)).toBe(false);
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ type: 'question' }));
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
