import { expect, test, describe, beforeEach, afterEach, vi } from 'vitest';
import { dialog, nativeImage } from 'electron';
import log from 'electron-log';
import { createHash } from 'crypto';
import { Favicons } from './favicons';
import { DEFAULT_FAVICON, FAVICON_DAYS_EXPIRATION } from './constants';
import { userDataPath } from '@/paths';
import * as core from '@/core';
import type { TTabId } from '~/types';
import fs from 'fs';
import path from 'path';

function faviconsFilePath(): string {
  return path.join(userDataPath(), 'favicons.json');
}

function cleanFaviconsFile(): void {
  const filePath = faviconsFilePath();
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

describe('Favicons.makeUrlHash', () => {
  let favicons: Favicons;

  beforeEach(() => {
    cleanFaviconsFile();
    favicons = new Favicons();
  });

  afterEach(() => {
    cleanFaviconsFile();
  });

  test('returns a sha256 hex hash', () => {
    expect(favicons.makeUrlHash('https://www.foo.com')).toMatch(/^[a-f0-9]{64}$/);
  });

  test('strips hash fragment before hashing', () => {
    const withHash = favicons.makeUrlHash('https://www.foo.com#aaa?boo=1');
    const withoutHash = favicons.makeUrlHash('https://www.foo.com');
    expect(withHash).toBe(withoutHash);
  });

  test('treats bare host and host with trailing slash as the same', () => {
    expect(favicons.makeUrlHash('https://www.foo.com')).toBe(
      favicons.makeUrlHash('https://www.foo.com/'),
    );
  });

  test('lowercases scheme and host before hashing', () => {
    expect(favicons.makeUrlHash('HTTPS://WWW.Foo.com')).toBe(
      favicons.makeUrlHash('https://www.foo.com'),
    );
  });

  test('preserves path case (paths are case-sensitive)', () => {
    expect(favicons.makeUrlHash('https://www.foo.com/X')).not.toBe(
      favicons.makeUrlHash('https://www.foo.com/x'),
    );
  });

  test('strips default port for https before hashing', () => {
    expect(favicons.makeUrlHash('https://www.foo.com:443/path')).toBe(
      favicons.makeUrlHash('https://www.foo.com/path'),
    );
  });

  test('strips default port for http before hashing', () => {
    expect(favicons.makeUrlHash('http://www.foo.com:80/path')).toBe(
      favicons.makeUrlHash('http://www.foo.com/path'),
    );
  });

  test('preserves non-default port', () => {
    expect(favicons.makeUrlHash('https://www.foo.com:8080/path')).not.toBe(
      favicons.makeUrlHash('https://www.foo.com/path'),
    );
  });

  test('collapses dot-segments in path', () => {
    expect(favicons.makeUrlHash('https://www.foo.com/a/./b/../c')).toBe(
      favicons.makeUrlHash('https://www.foo.com/a/c'),
    );
  });

  test('preserves query string when fragment is stripped', () => {
    expect(favicons.makeUrlHash('https://www.foo.com?utm_source=x#frag')).toBe(
      favicons.makeUrlHash('https://www.foo.com/?utm_source=x'),
    );
  });

  test('treats different query strings as different hashes', () => {
    expect(favicons.makeUrlHash('https://www.foo.com/?id=1')).not.toBe(
      favicons.makeUrlHash('https://www.foo.com/?id=2'),
    );
  });

  test('does not throw on invalid URL and still returns a hash', () => {
    expect(() => favicons.makeUrlHash('not-a-url')).not.toThrow();
    expect(favicons.makeUrlHash('not-a-url')).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe('Favicons.getFaviconByUrl', () => {
  let favicons: Favicons;
  let createFromDataURLSpy: ReturnType<typeof vi.spyOn>;
  let createFromBufferSpy: ReturnType<typeof vi.spyOn>;

  function seed(url: string, faviconUrl: string, created = Date.now()): string {
    const urlHash = favicons.makeUrlHash(url);
    const faviconHash = createHash('sha256').update(faviconUrl).digest('hex');
    const imgData = `data:image/png;base64,XXXXX`;
    favicons.set(`favicons.${faviconHash}`, { created, imgData });
    favicons.set(`byUrl.${urlHash}`, faviconHash);
    return imgData;
  }

  beforeEach(() => {
    cleanFaviconsFile();
    favicons = new Favicons();
    createFromDataURLSpy = vi.spyOn(nativeImage, 'createFromDataURL');
    createFromBufferSpy = vi.spyOn(nativeImage, 'createFromBuffer');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanFaviconsFile();
  });

  test('uses createFromDataURL with the stored imgData on hit', () => {
    const imgData = seed('https://example.com', 'https://example.com/favicon.ico');
    favicons.getFaviconByUrl('https://example.com');
    expect(createFromDataURLSpy).toHaveBeenCalledWith(imgData);
    expect(createFromBufferSpy).not.toHaveBeenCalled();
  });

  test('falls back to createFromBuffer with DEFAULT_FAVICON when URL has no entry', () => {
    favicons.getFaviconByUrl('https://unknown.com');
    expect(createFromBufferSpy).toHaveBeenCalledWith(DEFAULT_FAVICON);
    expect(createFromDataURLSpy).not.toHaveBeenCalled();
  });

  test('falls back when favicon is expired', () => {
    seed(
      'https://example.com',
      'https://example.com/favicon.ico',
      Date.now() - FAVICON_DAYS_EXPIRATION - 1,
    );
    favicons.getFaviconByUrl('https://example.com');
    expect(createFromBufferSpy).toHaveBeenCalledWith(DEFAULT_FAVICON);
    expect(createFromDataURLSpy).not.toHaveBeenCalled();
  });

  test('falls back when byUrl points to a non-existent favicon hash', () => {
    const urlHash = favicons.makeUrlHash('https://example.com');
    favicons.set(`byUrl.${urlHash}`, 'this-hash-does-not-exist');
    favicons.getFaviconByUrl('https://example.com');
    expect(createFromBufferSpy).toHaveBeenCalledWith(DEFAULT_FAVICON);
  });

  test('marks the fallback as a template image', () => {
    const fakeImage = { resize: vi.fn().mockReturnThis(), setTemplateImage: vi.fn() };
    createFromBufferSpy.mockReturnValue(fakeImage as never);

    favicons.getFaviconByUrl('https://unknown.com');

    expect(fakeImage.setTemplateImage).toHaveBeenCalledWith(true);
  });

  test('findFaviconByUrl returns null when URL has no entry', () => {
    expect(favicons.findFaviconByUrl('https://unknown.com')).toBeNull();
    expect(createFromBufferSpy).not.toHaveBeenCalled();
  });

  test('findFaviconByUrl returns null when favicon is expired', () => {
    seed(
      'https://example.com',
      'https://example.com/favicon.ico',
      Date.now() - FAVICON_DAYS_EXPIRATION - 1,
    );
    expect(favicons.findFaviconByUrl('https://example.com')).toBeNull();
  });

  test('matches the entry even when caller URL has a fragment', () => {
    const imgData = seed('https://example.com', 'https://example.com/favicon.ico');
    favicons.getFaviconByUrl('https://example.com#section');
    expect(createFromDataURLSpy).toHaveBeenCalledWith(imgData);
  });

  test('resizes to 12 by default', () => {
    const fakeImage = { resize: vi.fn().mockReturnThis(), setTemplateImage: vi.fn() };
    createFromBufferSpy.mockReturnValue(fakeImage as never);

    favicons.getFaviconByUrl('https://unknown.com');

    expect(fakeImage.resize).toHaveBeenCalledWith({ width: 12, height: 12 });
  });

  test('uses the size option when provided', () => {
    const fakeImage = { resize: vi.fn().mockReturnThis(), setTemplateImage: vi.fn() };
    createFromBufferSpy.mockReturnValue(fakeImage as never);

    favicons.getFaviconByUrl('https://unknown.com', { size: 24 });

    expect(fakeImage.resize).toHaveBeenCalledWith({ width: 24, height: 24 });
  });
});

describe('Favicons.parseFavicon', () => {
  const FAKE_FETCH_RESULT = 'data:image/png;base64,FAKE_PAYLOAD';

  let favicons: Favicons;
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    cleanFaviconsFile();
    favicons = new Favicons();
    fetchSpy = vi.spyOn(core, 'fetchFaviconUsingNet').mockResolvedValue(FAKE_FETCH_RESULT);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanFaviconsFile();
  });

  test('initializes with empty store', () => {
    expect(favicons.store).toEqual({ favicons: {}, byTab: {}, byUrl: {} });
  });

  test('cache miss: fetches, persists, and returns the fetched data', async () => {
    const tabId: TTabId = 1;
    const faviconUrl = 'https://example.com/favicon.ico';
    const tabUrl = 'https://example.com/page';
    const faviconHash = createHash('sha256').update(faviconUrl).digest('hex');
    const urlHash = favicons.makeUrlHash(tabUrl);

    const result = await favicons.parseFavicon(tabId, faviconUrl, tabUrl);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith(faviconUrl, undefined);
    expect(result).toBe(FAKE_FETCH_RESULT);

    const stored = favicons.get(`favicons.${faviconHash}`) as { created: number; imgData: string };
    expect(stored.imgData).toBe(FAKE_FETCH_RESULT);
    expect(stored.created).toBeGreaterThan(Date.now() - 5000);

    const byTab = favicons.get(`byTab.${tabId}`) as { latest: string; favicons: string[] };
    expect(byTab.latest).toBe(faviconHash);
    expect(byTab.favicons).toEqual([faviconHash]);

    expect(favicons.get(`byUrl.${urlHash}`)).toBe(faviconHash);
  });

  test('cache hit (not expired): does not fetch, returns cached imgData, and registers byTab/byUrl', async () => {
    const tabId: TTabId = 2;
    const faviconUrl = 'https://example.com/favicon.ico';
    const tabUrl = 'https://example.com/page';
    const faviconHash = createHash('sha256').update(faviconUrl).digest('hex');
    const urlHash = favicons.makeUrlHash(tabUrl);
    const cached = 'data:image/png;base64,CACHED';
    favicons.set(`favicons.${faviconHash}`, { created: Date.now(), imgData: cached });

    const result = await favicons.parseFavicon(tabId, faviconUrl, tabUrl);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result).toBe(cached);

    const byTab = favicons.get(`byTab.${tabId}`) as { latest: string; favicons: string[] };
    expect(byTab.latest).toBe(faviconHash);
    expect(byTab.favicons).toEqual([faviconHash]);
    expect(favicons.get(`byUrl.${urlHash}`)).toBe(faviconHash);
  });

  test('cache hit but expired: refetches and updates the entry', async () => {
    const tabId: TTabId = 3;
    const faviconUrl = 'https://example.com/favicon.ico';
    const tabUrl = 'https://example.com/page';
    const faviconHash = createHash('sha256').update(faviconUrl).digest('hex');
    const expiredCreated = Date.now() - FAVICON_DAYS_EXPIRATION - 1000;
    favicons.set(`favicons.${faviconHash}`, {
      created: expiredCreated,
      imgData: 'data:image/png;base64,STALE',
    });

    const result = await favicons.parseFavicon(tabId, faviconUrl, tabUrl);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(result).toBe(FAKE_FETCH_RESULT);

    const stored = favicons.get(`favicons.${faviconHash}`) as { created: number; imgData: string };
    expect(stored.imgData).toBe(FAKE_FETCH_RESULT);
    expect(stored.created).toBeGreaterThan(expiredCreated);
  });

  test('fetch rejects: returns null and does not persist anything', async () => {
    fetchSpy.mockRejectedValue(undefined);
    const tabId: TTabId = 4;
    const faviconUrl = 'https://broken.example.com/favicon.ico';
    const tabUrl = 'https://broken.example.com/';

    const result = await favicons.parseFavicon(tabId, faviconUrl, tabUrl);

    expect(result).toBeNull();
    expect(favicons.store).toEqual({ favicons: {}, byTab: {}, byUrl: {} });
  });

  test('multiple favicons for the same tab: appends to the favicons array and updates latest', async () => {
    const tabId: TTabId = 5;
    const tabUrl = 'https://example.com/';

    const first = await favicons.parseFavicon(tabId, 'https://example.com/a.ico', tabUrl);
    fetchSpy.mockResolvedValueOnce('data:image/png;base64,SECOND');
    const second = await favicons.parseFavicon(tabId, 'https://example.com/b.ico', tabUrl);

    expect(first).toBe(FAKE_FETCH_RESULT);
    expect(second).toBe('data:image/png;base64,SECOND');

    const byTab = favicons.get(`byTab.${tabId}`) as { latest: string; favicons: string[] };
    expect(byTab.favicons).toHaveLength(2);
    expect(byTab.latest).toBe(
      createHash('sha256').update('https://example.com/b.ico').digest('hex'),
    );
    expect(byTab.favicons[0]).toBe(
      createHash('sha256').update('https://example.com/a.ico').digest('hex'),
    );
  });

  test('byUrl already populated: points it to the newest favicon hash', async () => {
    const tabId: TTabId = 6;
    const tabUrl = 'https://example.com/';
    const urlHash = favicons.makeUrlHash(tabUrl);
    const existingHash = createHash('sha256').update('https://existing.ico').digest('hex');
    favicons.set(`byUrl.${urlHash}`, existingHash);

    await favicons.parseFavicon(tabId, 'https://example.com/new.ico', tabUrl);

    expect(favicons.get(`byUrl.${urlHash}`)).toBe(
      createHash('sha256').update('https://example.com/new.ico').digest('hex'),
    );
  });

  test('uses normalized tabUrl for the byUrl key (strips fragment)', async () => {
    const tabId: TTabId = 7;
    const tabUrl = 'https://example.com/page#section';
    const urlHash = favicons.makeUrlHash(tabUrl);

    await favicons.parseFavicon(tabId, 'https://example.com/favicon.ico', tabUrl);

    const storedHash = favicons.get(`byUrl.${urlHash}`);
    expect(storedHash).toBe(
      createHash('sha256').update('https://example.com/favicon.ico').digest('hex'),
    );
  });
});

describe('Favicons.parseFavicon concurrency and notifications', () => {
  let favicons: Favicons;

  beforeEach(() => {
    cleanFaviconsFile();
  });

  afterEach(() => {
    cleanFaviconsFile();
    vi.restoreAllMocks();
  });

  test('discards a slower older fetch that finishes after a newer one', async () => {
    favicons = new Favicons();
    let resolveOld: (value: string) => void = () => {};
    vi.spyOn(core, 'fetchFaviconUsingNet').mockImplementation((url: string) =>
      url.endsWith('old.ico')
        ? new Promise<string>((resolve) => (resolveOld = resolve))
        : Promise.resolve('data:image/png;base64,NEW'),
    );
    const pageUrl = 'https://example.com/page';
    const oldHash = createHash('sha256').update('https://example.com/old.ico').digest('hex');
    const newHash = createHash('sha256').update('https://example.com/new.ico').digest('hex');

    const oldRequest = favicons.parseFavicon(1, 'https://example.com/old.ico', pageUrl);
    const newResult = await favicons.parseFavicon(1, 'https://example.com/new.ico', pageUrl);
    resolveOld('data:image/png;base64,OLD');
    const oldResult = await oldRequest;

    expect(newResult).toBe('data:image/png;base64,NEW');
    expect(oldResult).toBeNull();
    expect(favicons.get('byTab.1')).toEqual({ latest: newHash, favicons: [newHash] });
    expect(favicons.get(`byUrl.${favicons.makeUrlHash(pageUrl)}`)).toBe(newHash);
    expect(favicons.get(`favicons.${oldHash}`)).toBeUndefined();
  });

  test('ignores a stale request of a deleted tab whose id was reissued', async () => {
    favicons = new Favicons();
    let resolveOld: (value: string) => void = () => {};
    vi.spyOn(core, 'fetchFaviconUsingNet').mockImplementation((url: string) =>
      url.endsWith('old.ico')
        ? new Promise<string>((resolve) => (resolveOld = resolve))
        : Promise.resolve('data:image/png;base64,NEW'),
    );
    const pageUrl = 'https://example.com/page';
    const oldHash = createHash('sha256').update('https://example.com/old.ico').digest('hex');
    const newHash = createHash('sha256').update('https://example.com/new.ico').digest('hex');

    const oldRequest = favicons.parseFavicon(1, 'https://example.com/old.ico', pageUrl);
    favicons.deleteFavicon(1);
    const newResult = await favicons.parseFavicon(1, 'https://example.com/new.ico', pageUrl);
    resolveOld('data:image/png;base64,OLD');
    const oldResult = await oldRequest;

    expect(newResult).toBe('data:image/png;base64,NEW');
    expect(oldResult).toBeNull();
    expect(favicons.get('byTab.1.latest')).toBe(newHash);
    expect(favicons.get(`favicons.${oldHash}`)).toBeUndefined();
    expect(favicons.get(`favicons.${newHash}`)).toEqual({
      created: expect.any(Number),
      imgData: 'data:image/png;base64,NEW',
    });
  });

  test('notifies a byUrl change only when the page favicon changes', async () => {
    const onByUrlChange = vi.fn();
    favicons = new Favicons({ onByUrlChange });
    vi.spyOn(core, 'fetchFaviconUsingNet').mockResolvedValue('data:image/png;base64,X');
    const pageUrl = 'https://example.com/page';

    await favicons.parseFavicon(1, 'https://example.com/a.ico', pageUrl);
    await favicons.parseFavicon(1, 'https://example.com/a.ico', pageUrl);
    expect(onByUrlChange).toHaveBeenCalledTimes(1);

    await favicons.parseFavicon(1, 'https://example.com/b.ico', pageUrl);
    expect(onByUrlChange).toHaveBeenCalledTimes(2);
  });
});

describe('Favicons.parseFavicon without persistence', () => {
  const FETCHED = 'data:image/png;base64,PRIVATE';
  const faviconUrl = 'https://private.example.com/favicon.ico';
  const pageUrl = 'https://private.example.com/page';

  let favicons: Favicons;
  let onByUrlChange: ReturnType<typeof vi.fn<() => void>>;
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    cleanFaviconsFile();
    onByUrlChange = vi.fn<() => void>();
    favicons = new Favicons({ onByUrlChange });
    fetchSpy = vi.spyOn(core, 'fetchFaviconUsingNet').mockResolvedValue(FETCHED);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanFaviconsFile();
  });

  test('cache miss: fetches and returns the data without writing to the store', async () => {
    const before = structuredClone(favicons.store);

    const result = await favicons.parseFavicon(1, faviconUrl, pageUrl, { persist: false });

    expect(fetchSpy).toHaveBeenCalledWith(faviconUrl, undefined);
    expect(result).toBe(FETCHED);
    expect(favicons.store).toEqual(before);
    expect(onByUrlChange).not.toHaveBeenCalled();
  });

  test('existing byUrl entry for the page is left pointing to its previous hash', async () => {
    const urlHash = favicons.makeUrlHash(pageUrl);
    favicons.set('favicons.other', { created: Date.now(), imgData: 'data:other' });
    favicons.set(`byUrl.${urlHash}`, 'other');
    const before = structuredClone(favicons.store);

    const result = await favicons.parseFavicon(1, faviconUrl, pageUrl, { persist: false });

    expect(fetchSpy).toHaveBeenCalledWith(faviconUrl, undefined);
    expect(result).toBe(FETCHED);
    expect(favicons.store).toEqual(before);
    expect(onByUrlChange).not.toHaveBeenCalled();
  });
});

describe('Favicons.getLastTabFavicon', () => {
  let favicons: Favicons;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    cleanFaviconsFile();
    favicons = new Favicons();
    errorSpy = vi.spyOn(log.scope('Favicons'), 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanFaviconsFile();
  });

  test('returns the imgData referenced by byTab.<id>.latest', () => {
    const tabId: TTabId = 1;
    const faviconHash = createHash('sha256')
      .update('https://example.com/favicon.ico')
      .digest('hex');
    const imgData = 'data:image/png;base64,VALID';
    favicons.set(`favicons.${faviconHash}`, { created: Date.now(), imgData });
    favicons.set(`byTab.${tabId}`, { latest: faviconHash, favicons: [faviconHash] });

    expect(favicons.getLastTabFavicon(tabId)).toBe(imgData);
  });

  test('returns null when byTab has no latest entry', () => {
    expect(favicons.getLastTabFavicon(999 as TTabId)).toBeNull();
  });

  test('returns null and logs error when latest hash points to a missing favicon', () => {
    const tabId: TTabId = 42;
    favicons.set(`byTab.${tabId}`, { latest: 'orphan-hash', favicons: ['orphan-hash'] });

    expect(favicons.getLastTabFavicon(tabId)).toBeNull();
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });
});

describe('Favicons.deleteFavicon', () => {
  let favicons: Favicons;

  beforeEach(() => {
    cleanFaviconsFile();
    favicons = new Favicons();
  });

  afterEach(() => {
    cleanFaviconsFile();
  });

  test('removes only byTab.<tabId> and leaves favicons/byUrl intact', () => {
    const tabId: TTabId = 1;
    const faviconHash = createHash('sha256')
      .update('https://example.com/favicon.ico')
      .digest('hex');
    const urlHash = favicons.makeUrlHash('https://example.com/page');
    favicons.set(`favicons.${faviconHash}`, {
      created: Date.now(),
      imgData: 'data:image/png;base64,X',
    });
    favicons.set(`byTab.${tabId}`, { latest: faviconHash, favicons: [faviconHash] });
    favicons.set(`byUrl.${urlHash}`, faviconHash);

    favicons.deleteFavicon(tabId);

    expect(favicons.get(`byTab.${tabId}`)).toBeUndefined();
    expect(favicons.get(`byUrl.${urlHash}`)).toBe(faviconHash);
    expect(favicons.get(`favicons.${faviconHash}`)).toBeDefined();
  });

  test('does not throw when called for a non-existent tabId', () => {
    expect(() => favicons.deleteFavicon(999 as TTabId)).not.toThrow();
    expect(favicons.store).toEqual({ favicons: {}, byTab: {}, byUrl: {} });
  });

  test('deletes favicon blobs that are no longer referenced by any tab or url', () => {
    const orphan = 'orphan-hash';
    const sharedWithTab = 'shared-tab-hash';
    const sharedWithUrl = 'shared-url-hash';
    const urlHash = favicons.makeUrlHash('https://example.com/page');
    for (const hash of [orphan, sharedWithTab, sharedWithUrl]) {
      favicons.set(`favicons.${hash}`, { created: Date.now(), imgData: `data:${hash}` });
    }
    favicons.set('byTab.1', { latest: orphan, favicons: [sharedWithTab, sharedWithUrl, orphan] });
    favicons.set('byTab.2', { latest: sharedWithTab, favicons: [sharedWithTab] });
    favicons.set(`byUrl.${urlHash}`, sharedWithUrl);

    favicons.deleteFavicon(1);

    expect(favicons.store).toEqual({
      favicons: {
        [sharedWithTab]: { created: expect.any(Number), imgData: `data:${sharedWithTab}` },
        [sharedWithUrl]: { created: expect.any(Number), imgData: `data:${sharedWithUrl}` },
      },
      byTab: { '2': { latest: sharedWithTab, favicons: [sharedWithTab] } },
      byUrl: { [urlHash]: sharedWithUrl },
    });
  });
});

describe('Favicons.cleanExpiredFavicons', () => {
  let favicons: Favicons;
  const expiredAt = () => Date.now() - FAVICON_DAYS_EXPIRATION - 1000;

  beforeEach(() => {
    cleanFaviconsFile();
    favicons = new Favicons();
  });

  afterEach(() => {
    cleanFaviconsFile();
  });

  test('removes an expired favicon that nothing references', async () => {
    favicons.set('favicons.expired', { created: expiredAt(), imgData: 'data:expired' });

    await favicons.cleanExpiredFavicons({ keepUrls: [], keepTabIds: [1] });

    expect(favicons.store).toEqual({ favicons: {}, byTab: {}, byUrl: {} });
    expect(JSON.parse(fs.readFileSync(faviconsFilePath(), 'utf8'))).toEqual({
      favicons: {},
      byTab: {},
      byUrl: {},
    });
  });

  test('keeps an expired favicon that is still the latest of a tab', async () => {
    const created = expiredAt();
    favicons.set('favicons.latest', { created, imgData: 'data:latest' });
    favicons.set('byTab.1', { latest: 'latest', favicons: ['latest'] });

    await favicons.cleanExpiredFavicons({ keepUrls: [], keepTabIds: [1] });

    expect(favicons.store).toEqual({
      favicons: { latest: { created, imgData: 'data:latest' } },
      byTab: { '1': { latest: 'latest', favicons: ['latest'] } },
      byUrl: {},
    });
  });

  test('prunes expired hashes from byTab history and byUrl', async () => {
    const fresh = Date.now();
    const urlExpired = favicons.makeUrlHash('https://old.example.com');
    const urlFresh = favicons.makeUrlHash('https://new.example.com');
    favicons.set('favicons.old', { created: expiredAt(), imgData: 'data:old' });
    favicons.set('favicons.new', { created: fresh, imgData: 'data:new' });
    favicons.set('byTab.1', { latest: 'new', favicons: ['old', 'new'] });
    favicons.set(`byUrl.${urlExpired}`, 'old');
    favicons.set(`byUrl.${urlFresh}`, 'new');

    await favicons.cleanExpiredFavicons({
      keepUrls: ['https://old.example.com', 'https://new.example.com'],
      keepTabIds: [1],
    });

    expect(favicons.store).toEqual({
      favicons: { new: { created: fresh, imgData: 'data:new' } },
      byTab: { '1': { latest: 'new', favicons: ['new'] } },
      byUrl: { [urlFresh]: 'new' },
    });
  });

  test('removes byUrl entries pointing to a favicon that no longer exists', async () => {
    const urlHash = favicons.makeUrlHash('https://gone.example.com');
    favicons.set(`byUrl.${urlHash}`, 'missing');

    await favicons.cleanExpiredFavicons({ keepUrls: ['https://gone.example.com'], keepTabIds: [] });

    expect(favicons.store).toEqual({ favicons: {}, byTab: {}, byUrl: {} });
  });

  test('drops byUrl entries of urls that are neither bookmarked nor open', async () => {
    const created = Date.now();
    const keptUrl = favicons.makeUrlHash('https://bookmarked.example.com');
    const droppedUrl = favicons.makeUrlHash('https://visited.example.com/search?q=1');
    const droppedTabUrl = favicons.makeUrlHash('https://visited.example.com/tab');
    favicons.set('favicons.kept', { created, imgData: 'data:kept' });
    favicons.set('favicons.orphan', { created, imgData: 'data:orphan' });
    favicons.set('favicons.tab', { created, imgData: 'data:tab' });
    favicons.set('byTab.1', { latest: 'tab', favicons: ['tab'] });
    favicons.set(`byUrl.${keptUrl}`, 'kept');
    favicons.set(`byUrl.${droppedUrl}`, 'orphan');
    favicons.set(`byUrl.${droppedTabUrl}`, 'tab');

    await favicons.cleanExpiredFavicons({
      keepUrls: ['https://bookmarked.example.com/'],
      keepTabIds: [1],
    });

    expect(favicons.store).toEqual({
      favicons: {
        kept: { created, imgData: 'data:kept' },
        tab: { created, imgData: 'data:tab' },
      },
      byTab: { '1': { latest: 'tab', favicons: ['tab'] } },
      byUrl: { [keptUrl]: 'kept' },
    });
  });

  test('drops byTab records of tabs that no longer exist', async () => {
    const created = Date.now();
    favicons.set('favicons.live', { created, imgData: 'data:live' });
    favicons.set('favicons.gone', { created: expiredAt(), imgData: 'data:gone' });
    favicons.set('byTab.1', { latest: 'live', favicons: ['live'] });
    favicons.set('byTab.2', { latest: 'gone', favicons: ['gone'] });

    await favicons.cleanExpiredFavicons({ keepUrls: [], keepTabIds: [1] });

    expect(favicons.store).toEqual({
      favicons: { live: { created, imgData: 'data:live' } },
      byTab: { '1': { latest: 'live', favicons: ['live'] } },
      byUrl: {},
    });
  });

  test('notifies a byUrl change only when url references are removed', async () => {
    const onByUrlChange = vi.fn();
    favicons = new Favicons({ onByUrlChange });
    const created = Date.now();
    const urlHash = favicons.makeUrlHash('https://example.com');
    favicons.set('favicons.a', { created, imgData: 'data:a' });
    favicons.set(`byUrl.${urlHash}`, 'a');

    await favicons.cleanExpiredFavicons({ keepUrls: ['https://example.com'], keepTabIds: [] });
    expect(onByUrlChange).not.toHaveBeenCalled();

    await favicons.cleanExpiredFavicons({ keepUrls: [], keepTabIds: [] });
    expect(onByUrlChange).toHaveBeenCalledTimes(1);
  });

  test('drops a retained byTab record whose latest favicon has no blob', async () => {
    vi.spyOn(log.scope('Favicons'), 'error').mockImplementation(() => {});
    favicons.set('byTab.1', { latest: 'missing', favicons: ['missing'] });

    await favicons.cleanExpiredFavicons({ keepUrls: [], keepTabIds: [1] });

    expect(favicons.store.byTab).toEqual({});
    expect(favicons.getLastTabFavicon(1)).toBeNull();
    vi.restoreAllMocks();
  });

  test('removes history hashes without a blob from a retained byTab record', async () => {
    const created = Date.now();
    favicons.set('favicons.a', { created, imgData: 'data:a' });
    favicons.set('byTab.1', { latest: 'a', favicons: ['ghost', 'a'] });

    await favicons.cleanExpiredFavicons({ keepUrls: [], keepTabIds: [1] });

    expect(favicons.store).toEqual({
      favicons: { a: { created, imgData: 'data:a' } },
      byTab: { '1': { latest: 'a', favicons: ['a'] } },
      byUrl: {},
    });
  });

  test('leaves a store without expired favicons unchanged', async () => {
    const created = Date.now();
    const urlHash = favicons.makeUrlHash('https://example.com');
    favicons.set('favicons.a', { created, imgData: 'data:a' });
    favicons.set('byTab.1', { latest: 'a', favicons: ['a'] });
    favicons.set(`byUrl.${urlHash}`, 'a');
    const before = structuredClone(favicons.store);

    await favicons.cleanExpiredFavicons({ keepUrls: ['https://example.com'], keepTabIds: [1] });

    expect(favicons.store).toEqual(before);
  });
});

describe('Favicons constructor / favicons.json corruption', () => {
  let dialogSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    cleanFaviconsFile();
    dialogSpy = vi.spyOn(dialog, 'showErrorBox').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanFaviconsFile();
  });

  function writeRaw(content: string): void {
    fs.writeFileSync(faviconsFilePath(), content, 'utf-8');
  }

  test('loads existing valid data from favicons.json', () => {
    const stored = {
      favicons: { abc: { created: 1, imgData: 'data:png,X' } },
      byTab: { 'tab-1': { latest: 'abc', favicons: ['abc'] } },
      byUrl: { urlHash: 'abc' },
    };
    writeRaw(JSON.stringify(stored));

    const favicons = new Favicons();

    expect(favicons.get('favicons.abc')).toEqual({ created: 1, imgData: 'data:png,X' });
    expect(favicons.get('byTab.tab-1')).toEqual({ latest: 'abc', favicons: ['abc'] });
    expect(dialogSpy).not.toHaveBeenCalled();
  });

  test('falls back to defaults when favicons.json is not valid JSON', () => {
    writeRaw('{ this is not json');

    const favicons = new Favicons();

    // electron-store's `clearInvalidConfig: true` merges the constructor
    // `defaults` over the empty result of a failed JSON parse, so we end up
    // with the default store. No dialog is raised for this specific case
    // because the recovery happens before Zod ever sees the data.
    expect(favicons.store).toEqual({ favicons: {}, byTab: {}, byUrl: {} });
    expect(dialogSpy).not.toHaveBeenCalled();
  });

  test('falls back to defaults when JSON has extra fields (strict mode)', () => {
    writeRaw(JSON.stringify({ favicons: {}, byTab: {}, byUrl: {}, extra: 'not-allowed' }));

    const favicons = new Favicons();

    expect(favicons.store).toEqual({ favicons: {}, byTab: {}, byUrl: {} });
    expect(dialogSpy).toHaveBeenCalledTimes(1);
  });
});
