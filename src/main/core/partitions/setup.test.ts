import { describe, expect, test, beforeEach, afterEach, vi } from 'vitest';
import { session, type Session } from 'electron';
import { Browser, adblocker, config, partitions } from '@/core';
import { setupPartitionSession, syncPartitions } from './setup';

function fakeSession() {
  return {
    registerPreloadScript: vi.fn(),
    setSpellCheckerLanguages: vi.fn(),
    setDisplayMediaRequestHandler: vi.fn(),
    setPermissionRequestHandler: vi.fn(),
    on: vi.fn(),
    webRequest: { onBeforeSendHeaders: vi.fn() },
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
    vi.spyOn(session, 'fromPartition').mockImplementation(() => fakeSession());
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
});
