import { afterEach, describe, expect, test, vi } from 'vitest';

const executeInMainWorld = vi.fn();
const on = vi.fn();
const watchChromeLabels = vi.fn();

vi.mock('./webstore/labels', () => ({ watchChromeLabels }));

vi.mock('electron', () => ({
  contextBridge: { executeInMainWorld },
  ipcRenderer: { invoke: vi.fn(), on },
}));

async function loadAt(href: string) {
  vi.resetModules();
  executeInMainWorld.mockReset();
  watchChromeLabels.mockReset();
  vi.stubGlobal('location', { href });
  vi.stubGlobal('document', { title: 'store' });
  await import('./webstore.preload');
}

describe('webstore preload', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('injects the Web Store API on store pages', async () => {
    await loadAt('https://chromewebstore.google.com/detail/x');
    expect(executeInMainWorld).toHaveBeenCalledTimes(1);
    const [{ func, args }] = executeInMainWorld.mock.calls[0];
    const { installWebStoreApi, WEBSTORE_API } = await import('./webstore/api');
    expect(func).toBe(installWebStoreApi);
    expect(args[0]).toEqual(WEBSTORE_API);
    expect(typeof args[1]).toBe('function');
    expect(typeof args[2]).toBe('function');
    expect(args[3]).not.toMatch(/Electron\//);
  });

  test('replaces the Chrome wording of the install button on store pages', async () => {
    await loadAt('https://chromewebstore.google.com/detail/x');
    expect(watchChromeLabels).toHaveBeenCalledWith(document);
  });

  test('forwards management events from the main process to the page', async () => {
    await loadAt('https://chromewebstore.google.com/detail/x');
    const [{ args }] = executeInMainWorld.mock.calls[0];
    const dispatch = vi.fn();
    on.mockReset();

    args[2](dispatch);

    expect(on).toHaveBeenCalledWith('webstore:management-event', expect.any(Function));
    on.mock.calls[0][1]({}, 'management.onUninstalled', 'x');
    expect(dispatch).toHaveBeenCalledWith('management.onUninstalled', 'x');
  });

  test.each(['https://example.com/', 'https://chrome.google.com/', 'chrome-extension://x/'])(
    'does nothing on %s',
    async (href) => {
      await loadAt(href);
      expect(executeInMainWorld).not.toHaveBeenCalled();
      expect(watchChromeLabels).not.toHaveBeenCalled();
    },
  );
});
