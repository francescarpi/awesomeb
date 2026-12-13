import { beforeEach, describe, expect, test, vi } from 'vitest';

const { fromLists, deserialize, fsStat, fsReadFile, fsWriteFile, match } = vi.hoisted(() => ({
  fromLists: vi.fn(),
  deserialize: vi.fn(),
  fsStat: vi.fn(),
  fsReadFile: vi.fn(),
  fsWriteFile: vi.fn(),
  match: vi.fn(),
}));

vi.mock('@ghostery/adblocker-electron', () => ({
  ElectronBlocker: {
    fromLists: (...args: unknown[]) => fromLists(...args),
    deserialize: (...args: unknown[]) => deserialize(...args),
  },
  Request: {
    fromRawDetails: (details: { url: string; type: string }) => details,
  },
}));

vi.mock('@/paths', () => ({
  userDataPath: () => '/tmp/awesomeb-safe-browsing-test',
}));

vi.mock('fs', () => ({
  promises: {
    stat: (...args: unknown[]) => fsStat(...args),
    readFile: (...args: unknown[]) => fsReadFile(...args),
    writeFile: (...args: unknown[]) => fsWriteFile(...args),
  },
}));

import { SafeBrowsing, SAFE_BROWSING_LISTS } from './safe-browsing';

const engine = {
  match: (request: { url: string }) => ({ match: match(request.url) }),
  serialize: () => new Uint8Array([1, 2, 3]),
};

describe('SafeBrowsing', () => {
  let safeBrowsing: SafeBrowsing;

  beforeEach(() => {
    vi.clearAllMocks();
    match.mockImplementation((url: string) => url.includes('phish.example'));
    fsStat.mockRejectedValue(new Error('ENOENT'));
    fsWriteFile.mockResolvedValue(undefined);
    fromLists.mockResolvedValue(engine);
    deserialize.mockReturnValue(engine);
    safeBrowsing = new SafeBrowsing();
  });

  test('checks nothing while disabled', () => {
    expect(safeBrowsing.check('https://phish.example/')).toBeNull();
    expect(safeBrowsing.check('https://paypal.com@evil.example/')).toBeNull();
  });

  test('downloads the lists and caches the engine when there is no cache', async () => {
    await safeBrowsing.enable();

    expect(fromLists).toHaveBeenCalledWith(fetch, SAFE_BROWSING_LISTS, {
      loadCosmeticFilters: false,
    });
    expect(fsWriteFile).toHaveBeenCalledTimes(1);
    expect(safeBrowsing.isReady).toBe(true);
    safeBrowsing.disable();
  });

  test('uses a fresh cache without downloading', async () => {
    fsStat.mockResolvedValue({ mtimeMs: Date.now() });
    fsReadFile.mockResolvedValue(Buffer.from([1]));

    await safeBrowsing.enable();

    expect(deserialize).toHaveBeenCalledTimes(1);
    expect(fromLists).not.toHaveBeenCalled();
    safeBrowsing.disable();
  });

  test('keeps a stale cache when the download fails', async () => {
    fsStat.mockResolvedValue({ mtimeMs: 0 });
    fsReadFile.mockResolvedValue(Buffer.from([1]));
    fromLists.mockRejectedValue(new Error('offline'));

    await safeBrowsing.enable();

    expect(safeBrowsing.check('https://phish.example/login')).toBe('blocklist');
    safeBrowsing.disable();
  });

  test('flags listed sites and deceptive URLs, and ignores the rest', async () => {
    await safeBrowsing.enable();

    expect(safeBrowsing.check('https://phish.example/login')).toBe('blocklist');
    expect(safeBrowsing.check('https://paypal.com@evil.example/')).toBe('deceptive-url');
    expect(safeBrowsing.check('https://example.com/')).toBeNull();
    expect(safeBrowsing.check('awesomeb://settings/')).toBeNull();
    expect(safeBrowsing.check('not a url')).toBeNull();
    safeBrowsing.disable();
  });

  test('stops warning only about the exact URL the user chose to visit', async () => {
    await safeBrowsing.enable();

    safeBrowsing.allow('https://phish.example/login');

    expect(safeBrowsing.check('https://phish.example/login')).toBeNull();
    expect(safeBrowsing.check('https://phish.example/other')).toBe('blocklist');
    safeBrowsing.disable();
  });

  test('retries the download with backoff when there is no engine', async () => {
    vi.useFakeTimers();
    try {
      fromLists
        .mockRejectedValueOnce(new Error('offline'))
        .mockRejectedValueOnce(new Error('offline'));

      await safeBrowsing.enable();
      expect(safeBrowsing.isReady).toBe(false);

      await vi.advanceTimersByTimeAsync(60 * 1000);
      expect(fromLists).toHaveBeenCalledTimes(2);
      expect(safeBrowsing.isReady).toBe(false);

      await vi.advanceTimersByTimeAsync(60 * 1000);
      expect(fromLists).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(60 * 1000);
      expect(fromLists).toHaveBeenCalledTimes(3);
      expect(safeBrowsing.isReady).toBe(true);
    } finally {
      safeBrowsing.disable();
      vi.useRealTimers();
    }
  });

  test('stops retrying once disabled', async () => {
    vi.useFakeTimers();
    try {
      fromLists.mockRejectedValue(new Error('offline'));

      await safeBrowsing.enable();
      safeBrowsing.disable();
      await vi.advanceTimersByTimeAsync(60 * 60 * 1000);

      expect(fromLists).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  test('stops checking once disabled', async () => {
    await safeBrowsing.enable();
    safeBrowsing.disable();

    expect(safeBrowsing.check('https://phish.example/')).toBeNull();
  });
});
