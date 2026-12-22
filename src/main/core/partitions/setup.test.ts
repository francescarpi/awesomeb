import { describe, expect, test, beforeEach, afterEach, vi } from 'vitest';
import { session, type Session } from 'electron';
import { Browser, adblocker, config, partitions } from '@/core';
import type { IWinDesConTab } from '~/types';
import { setupPartitionSession, setupPrivateSession, syncPartitions } from './setup';

function fakeSession() {
  return {
    registerPreloadScript: vi.fn(),
    setSpellCheckerLanguages: vi.fn(),
    setDisplayMediaRequestHandler: vi.fn(),
    setPermissionRequestHandler: vi.fn(),
    setPermissionCheckHandler: vi.fn(),
    on: vi.fn(),
    webRequest: { onBeforeRequest: vi.fn(), onBeforeSendHeaders: vi.fn() },
    protocol: { isProtocolHandled: vi.fn(() => false), handle: vi.fn() },
    serviceWorkers: {
      on: vi.fn(),
      getWorkerFromVersionID: vi.fn(),
      getAllRunning: vi.fn(() => ({})),
    },
    extensions: { getExtension: vi.fn(), loadExtension: vi.fn(), on: vi.fn() },
  } as unknown as Session;
}

describe('syncPartitions', () => {
  let browser: Browser;

  beforeEach(() => {
    const sessions = new Map<string, Session>();
    vi.spyOn(session, 'fromPartition').mockImplementation((id: string) => {
      const existing = sessions.get(id) ?? fakeSession();
      sessions.set(id, existing);
      return existing;
    });
    vi.spyOn(adblocker, 'enable').mockResolvedValue();
    vi.spyOn(adblocker, 'init').mockResolvedValue();
    config.set('partitions', [{ name: 'Work', color: '#ff0000' }]);
    browser = new Browser();
    partitions.init();
    browser.createWindow(1, { withDesktops: true });
  });

  afterEach(() => {
    config.set('partitions', []);
    vi.restoreAllMocks();
  });

  test('moves the tabs of a removed profile to the default profile', async () => {
    const work = await browser.openURL('http://work.com', { partitionId: 'persist:work' });
    const other = await browser.openURL('http://other.com');
    expect(work!.tab.partition.id).toBe('persist:work');

    const result = await syncPartitions(browser, []);

    expect(result.removed.map((p) => p.id)).toEqual(['persist:work']);
    expect(browser.getTab(work!.tab.id)).toBeNull();
    const urls = browser.tabs.map(({ tab }) => [tab.url, tab.partition.id]);
    expect(urls).toContainEqual(['http://work.com/', partitions.default.id]);
    expect(browser.getTab(other!.tab.id)).not.toBeNull();
  });

  test('stops ad blocking in the session of a removed profile', async () => {
    const disableSpy = vi.spyOn(adblocker, 'disableInSession');
    const work = partitions.get('persist:work')!;

    await syncPartitions(browser, []);

    expect(disableSpy).toHaveBeenCalledWith(work.ses);
  });

  test('enables ad blocking in the session of a new profile when it is on', async () => {
    vi.spyOn(config, 'adBlockEnabled', 'get').mockReturnValue(true);

    const result = await syncPartitions(browser, [
      { name: 'Work', color: '#ff0000' },
      { name: 'Home', color: '#00ff00' },
    ]);

    expect(result.added.map((p) => p.id)).toEqual(['persist:home']);
    expect(adblocker.enable).toHaveBeenCalledWith([partitions.get('persist:home')!.ses]);
  });

  test('does not enable ad blocking in a new profile when it is off', async () => {
    vi.spyOn(config, 'adBlockEnabled', 'get').mockReturnValue(false);

    await syncPartitions(browser, [{ name: 'Home', color: '#00ff00' }]);

    expect(adblocker.enable).not.toHaveBeenCalled();
  });

  test('prepares the session of a profile only once when it is added again', async () => {
    const work = partitions.get('persist:work')!;
    await setupPartitionSession(browser, work);

    await syncPartitions(browser, []);
    await syncPartitions(browser, [{ name: 'Work', color: '#ff0000' }]);

    expect(partitions.get('persist:work')).toBe(work);
    expect(work.ses.setDisplayMediaRequestHandler).toHaveBeenCalledTimes(1);
    expect(work.ses.webRequest.onBeforeSendHeaders).toHaveBeenCalledTimes(1);
  });

  test('moves a tab without URL of a removed profile to the default profile', async () => {
    const window = browser.getWindow(1)!;
    const desktop = window.selectedDesktop;
    const tabContainer = desktop.createTabContainer(browser.idGenerator.nextTabContainerId);
    const tab = tabContainer.createTab(browser.idGenerator.nextTabId, {
      partition: partitions.get('persist:work')!,
    });
    browser.indexTab(window, desktop, tabContainer, tab);

    await syncPartitions(browser, []);

    expect(browser.getTab(tab.id)).toBeNull();
    expect(tabContainer.tabs).toHaveLength(1);
    expect(tabContainer.tabs[0].partition).toBe(partitions.default);
    expect(tabContainer.tabs[0].url).toBeNull();
  });

  test('keeps the suspended tabs of a removed profile suspended', async () => {
    const work = await browser.openURL('http://work.com', { partitionId: 'persist:work' });
    await browser.openURL('http://other.com', { selectTab: true });
    work!.tab.suspend();

    await syncPartitions(browser, []);

    const moved = work!.tabContainer.tabs[0];
    expect(moved.partition).toBe(partitions.default);
    expect(moved.suspended).toBe(true);
  });

  test('does not stop ad blocking in the default session when a profile named Default is removed', async () => {
    const disableSpy = vi.spyOn(adblocker, 'disableInSession');

    await syncPartitions(browser, [
      { name: 'Work', color: '#ff0000' },
      { name: 'Default', color: '#00ff00' },
    ]);
    await syncPartitions(browser, [{ name: 'Work', color: '#ff0000' }]);

    expect(disableSpy).not.toHaveBeenCalledWith(partitions.default.ses);
  });

  test('runs overlapping syncs one after another', async () => {
    await browser.openURL('http://work.com', { partitionId: 'persist:work' });
    const events: string[] = [];
    const sync = partitions.sync.bind(partitions);
    vi.spyOn(partitions, 'sync').mockImplementation((configs) => {
      events.push('sync');
      return sync(configs);
    });
    vi.spyOn(browser, 'replaceTab').mockImplementation(async () => {
      events.push('replace-start');
      await new Promise((resolve) => setTimeout(resolve, 10));
      events.push('replace-end');
      return null as IWinDesConTab | null;
    });

    await Promise.all([
      syncPartitions(browser, []),
      syncPartitions(browser, [{ name: 'Work', color: '#ff0000' }]),
    ]);

    expect(events).toEqual(['sync', 'replace-start', 'replace-end', 'sync']);
  });

  test('registers a permission handler in the private session that denies unknown requests', async () => {
    const ses = partitions.private.ses;

    setupPrivateSession(browser, partitions.private);

    const handler = vi.mocked(ses.setPermissionRequestHandler).mock.calls[0]?.[0];
    expect(handler).toBeTypeOf('function');
    const callback = vi.fn();
    await handler!({ id: 987654 } as Electron.WebContents, 'media', callback, {} as never);
    expect(callback).toHaveBeenCalledWith(false);
  });

  test('prepares the private session only once', () => {
    setupPrivateSession(browser, partitions.private);
    setupPrivateSession(browser, partitions.private);

    expect(partitions.private.ses.setPermissionRequestHandler).toHaveBeenCalledTimes(1);
    expect(partitions.private.ses.serviceWorkers.on).not.toHaveBeenCalled();
  });

  test('serves only the extension popup failure page of the UI to a profile session', async () => {
    await syncPartitions(browser, [
      { name: 'Work', color: '#ff0000' },
      { name: 'Popup Test', color: '#00ff00' },
    ]);
    const ses = partitions.get('persist:popup-test')!.ses;

    const [scheme, handler] = vi.mocked(ses.protocol.handle).mock.calls[0];
    expect(scheme).toBe('awesomeb-ui');
    const response = await handler(new Request('awesomeb-ui://app/window/'));
    expect(response.status).toBe(404);
  });
});
