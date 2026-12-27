import { describe, expect, test, beforeEach, vi } from 'vitest';
import { ChromeBookmarks } from './bookmarks';
import { partitions } from '@/core';
import { ExtensionPopup } from '../popup';
import { Browser, Window } from '@/core';
import type { IBookmark, IExtension } from '~/types';

const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
const EXTENSION_URL = `chrome-extension://${EXTENSION_ID}/`;

const testExtension = {
  id: EXTENSION_ID,
  enabled: true,
  manifest: { permissions: ['bookmarks'] },
} as unknown as IExtension;

function subscribeToBookmarks(browser: Browser): void {
  vi.spyOn(browser.extensions, 'getExtension').mockReturnValue(testExtension);
  for (const name of ['onCreated', 'onChanged', 'onMoved', 'onRemoved']) {
    browser.extensions.chrome.events.subscribe(EXTENSION_ID, `bookmarks.${name}`);
  }
}

function createTestUrlBookmark(partial?: Partial<IBookmark>): IBookmark {
  return {
    id: 'test-url-id',
    type: 'url',
    url: 'https://example.com',
    title: 'Test Bookmark',
    dateAdded: 1234567890,
    ...partial,
  };
}

function createTestFolderBookmark(partial?: Partial<IBookmark>): IBookmark {
  return {
    id: 'test-folder-id',
    type: 'folder',
    title: 'Test Folder',
    children: [],
    dateAdded: 1234567890,
    ...partial,
  };
}

interface FakePopup {
  webContents: {
    isDestroyed: () => boolean;
    getURL: () => string;
    send: ReturnType<typeof vi.fn>;
  };
}

function createFakePopup({ destroyed = false }: { destroyed?: boolean } = {}): FakePopup {
  return {
    webContents: {
      isDestroyed: () => destroyed,
      getURL: () => `${EXTENSION_URL}popup.html`,
      send: vi.fn(),
    },
  };
}

interface FakeServiceWorker {
  versionId: number;
  scriptURL: string;
  isDestroyed: () => boolean;
  send: ReturnType<typeof vi.fn>;
}

function createFakeServiceWorker(versionId: number, { destroyed = false } = {}): FakeServiceWorker {
  return {
    versionId,
    scriptURL: `${EXTENSION_URL}sw.js`,
    isDestroyed: () => destroyed,
    send: vi.fn(),
  };
}

describe('ChromeBookmarks.notifyChanged', () => {
  let browser: Browser;
  let chromeBookmarks: ChromeBookmarks;
  let popup1: FakePopup;
  let popup2: FakePopup;
  let sw1: FakeServiceWorker;
  let sw2: FakeServiceWorker;

  beforeEach(() => {
    browser = new Browser();
    chromeBookmarks = new ChromeBookmarks(browser);
    subscribeToBookmarks(browser);

    popup1 = createFakePopup();
    popup2 = createFakePopup();
    sw1 = createFakeServiceWorker(101);
    sw2 = createFakeServiceWorker(102);

    vi.spyOn(ExtensionPopup.prototype, 'webContents', 'get').mockReturnValue(
      popup1.webContents as never,
    );

    vi.spyOn(browser, 'windows', 'get').mockReturnValue([
      { getView: (id: string) => (id === 'extension-popup' ? (popup1 as never) : null) } as never,
      { getView: (id: string) => (id === 'extension-popup' ? (popup2 as never) : null) } as never,
    ]);

    vi.spyOn(partitions, 'allForExtensions', 'get').mockReturnValue([
      {
        ses: {
          serviceWorkers: {
            getAllRunning: () => ({ 101: {}, 102: {} }),
            getWorkerFromVersionID: (versionId: number) => {
              if (versionId === 101) return sw1 as never;
              if (versionId === 102) return sw2 as never;
              return undefined;
            },
          },
        },
      } as never,
    ]);
  });

  test('broadcasts bookmarks.onCreated to all popups and service workers', () => {
    const url = createTestUrlBookmark({ id: 'new-url' });

    chromeBookmarks.notifyChanged({
      kind: 'created',
      parentId: 'root',
      items: [url],
    });

    const expectedChannel = 'extensions:crx-event:bookmarks.onCreated';
    const expectedParams = {
      id: 'new-url',
      bookmark: expect.objectContaining({
        id: 'new-url',
        parentId: '2',
      }),
    };

    expect(popup1.webContents.send).toHaveBeenCalledWith(expectedChannel, expectedParams);
    expect(popup2.webContents.send).toHaveBeenCalledWith(expectedChannel, expectedParams);
    expect(sw1.send).toHaveBeenCalledWith(expectedChannel, expectedParams);
    expect(sw2.send).toHaveBeenCalledWith(expectedChannel, expectedParams);
  });

  test("maps internal 'root' parentId to OTHER_ID ('2') in the emitted BookmarkTreeNode", () => {
    const url = createTestUrlBookmark({ id: 'new-url' });

    chromeBookmarks.notifyChanged({
      kind: 'created',
      parentId: 'root',
      items: [url],
    });

    const call = popup1.webContents.send.mock.calls[0];
    const params = call[1];
    expect(params.bookmark.parentId).toBe('2');
  });

  test('preserves non-root parentId in the emitted BookmarkTreeNode', () => {
    const url = createTestUrlBookmark({ id: 'child-url' });

    chromeBookmarks.notifyChanged({
      kind: 'created',
      parentId: 'parent-folder',
      items: [url],
    });

    const call = popup1.webContents.send.mock.calls[0];
    const params = call[1];
    expect(params.id).toBe('child-url');
    expect(params.bookmark.parentId).toBe('parent-folder');
  });

  test('emits one event per created item when multiple items are created', () => {
    const url1 = createTestUrlBookmark({ id: 'url-1' });
    const url2 = createTestUrlBookmark({ id: 'url-2' });

    chromeBookmarks.notifyChanged({
      kind: 'created',
      parentId: 'root',
      items: [url1, url2],
    });

    expect(popup1.webContents.send).toHaveBeenCalledTimes(2);
    expect(sw1.send).toHaveBeenCalledTimes(2);

    const firstCall = popup1.webContents.send.mock.calls[0];
    const secondCall = popup1.webContents.send.mock.calls[1];
    expect(firstCall[1].id).toBe('url-1');
    expect(secondCall[1].id).toBe('url-2');
  });

  test('includes children when a folder with bookmarks is created', () => {
    const child = createTestUrlBookmark({ id: 'child', title: 'Child Site' });
    const folder = createTestFolderBookmark({
      id: 'new-folder',
      title: 'New Folder',
      children: [child],
    }) as IBookmark & { type: 'folder'; children: IBookmark[] };

    chromeBookmarks.notifyChanged({
      kind: 'created',
      parentId: 'root',
      items: [folder],
    });

    const call = popup1.webContents.send.mock.calls[0];
    const params = call[1];
    expect(params.id).toBe('new-folder');
    expect(params.bookmark.children).toHaveLength(1);
    expect(params.bookmark.children?.[0].id).toBe('child');
    expect(params.bookmark.children?.[0].parentId).toBe('new-folder');
  });

  test('does not broadcast anything when tree and previousTree are equal', () => {
    const tree = [createTestUrlBookmark({ id: 'a' })];
    chromeBookmarks.notifyChanged({
      kind: 'updated',
      tree,
      previousTree: tree,
    });

    expect(popup1.webContents.send).not.toHaveBeenCalled();
    expect(popup2.webContents.send).not.toHaveBeenCalled();
    expect(sw1.send).not.toHaveBeenCalled();
    expect(sw2.send).not.toHaveBeenCalled();
  });

  test('skips destroyed popups without throwing or affecting other targets', () => {
    popup1.webContents.isDestroyed = () => true;
    const sendSpy = popup1.webContents.send;
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(() =>
      chromeBookmarks.notifyChanged({
        kind: 'created',
        parentId: 'root',
        items: [createTestUrlBookmark({ id: 'x' })],
      }),
    ).not.toThrow();

    expect(sendSpy).not.toHaveBeenCalled();
    expect(popup2.webContents.send).toHaveBeenCalled();
    expect(sw1.send).toHaveBeenCalled();

    consoleWarn.mockRestore();
  });

  test('skips destroyed service workers without throwing or affecting other targets', () => {
    sw1.isDestroyed = () => true;
    const sendSpy = sw1.send;
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(() =>
      chromeBookmarks.notifyChanged({
        kind: 'created',
        parentId: 'root',
        items: [createTestUrlBookmark({ id: 'x' })],
      }),
    ).not.toThrow();

    expect(sendSpy).not.toHaveBeenCalled();
    expect(popup1.webContents.send).toHaveBeenCalled();
    expect(sw2.send).toHaveBeenCalled();

    consoleWarn.mockRestore();
  });

  test('continues broadcasting to other targets when one popup throws', () => {
    popup1.webContents.send = vi.fn(() => {
      throw new Error('popup crashed');
    });
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(() =>
      chromeBookmarks.notifyChanged({
        kind: 'created',
        parentId: 'root',
        items: [createTestUrlBookmark({ id: 'x' })],
      }),
    ).not.toThrow();

    expect(popup2.webContents.send).toHaveBeenCalled();
    expect(sw1.send).toHaveBeenCalled();
    expect(sw2.send).toHaveBeenCalled();

    consoleWarn.mockRestore();
  });

  test('continues broadcasting to other targets when one service worker throws', () => {
    sw1.send = vi.fn(() => {
      throw new Error('sw crashed');
    });
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(() =>
      chromeBookmarks.notifyChanged({
        kind: 'created',
        parentId: 'root',
        items: [createTestUrlBookmark({ id: 'x' })],
      }),
    ).not.toThrow();

    expect(popup1.webContents.send).toHaveBeenCalled();
    expect(popup2.webContents.send).toHaveBeenCalled();
    expect(sw2.send).toHaveBeenCalled();

    consoleWarn.mockRestore();
  });

  test('does not throw when there are no popups and no service workers', () => {
    vi.spyOn(browser, 'windows', 'get').mockReturnValue([]);
    vi.spyOn(partitions, 'allForExtensions', 'get').mockReturnValue([]);

    expect(() =>
      chromeBookmarks.notifyChanged({
        kind: 'created',
        parentId: 'root',
        items: [createTestUrlBookmark({ id: 'x' })],
      }),
    ).not.toThrow();
  });
});

describe('ChromeBookmarks.notifyChanged - diff on update()', () => {
  let browser: Browser;
  let chromeBookmarks: ChromeBookmarks;
  let popup: FakePopup;
  let sw: FakeServiceWorker;

  function setupChromeBookmarks(initialBookmarks: IBookmark[]): void {
    browser = new Browser();
    chromeBookmarks = new ChromeBookmarks(browser);
    subscribeToBookmarks(browser);

    popup = createFakePopup();
    sw = createFakeServiceWorker(101);

    vi.spyOn(ExtensionPopup.prototype, 'webContents', 'get').mockReturnValue(
      popup.webContents as never,
    );
    vi.spyOn(browser, 'windows', 'get').mockReturnValue([
      { getView: (id: string) => (id === 'extension-popup' ? (popup as never) : null) } as never,
    ]);
    vi.spyOn(partitions, 'allForExtensions', 'get').mockReturnValue([
      {
        ses: {
          serviceWorkers: {
            getAllRunning: () => ({ 101: {} }),
            getWorkerFromVersionID: (versionId: number) =>
              versionId === 101 ? (sw as never) : undefined,
          },
        },
      } as never,
    ]);

    browser.bookmarks.update(initialBookmarks);
    popup.webContents.send.mockClear();
    sw.send.mockClear();
  }

  test('lazily initializes previous tree on first update without emitting events', () => {
    setupChromeBookmarks([createTestUrlBookmark({ id: 'a' }), createTestUrlBookmark({ id: 'b' })]);

    expect(chromeBookmarks).toBeDefined();
    expect(popup.webContents.send).not.toHaveBeenCalled();
    expect(sw.send).not.toHaveBeenCalled();
  });

  test('emits onRemoved when a bookmark is deleted via update()', () => {
    setupChromeBookmarks([createTestUrlBookmark({ id: 'a' }), createTestUrlBookmark({ id: 'b' })]);

    browser.bookmarks.update([createTestUrlBookmark({ id: 'a' })]);

    const removedCall = popup.webContents.send.mock.calls.find(
      (c) => c[0] === 'extensions:crx-event:bookmarks.onRemoved',
    );
    expect(removedCall).toBeDefined();
    expect(removedCall![1].id).toBe('b');
    expect(removedCall![1].removeInfo.node.id).toBe('b');
    expect(removedCall![1].removeInfo.parentId).toBe('2');
  });

  test('emits onRemoved when a folder with children is deleted', () => {
    const child = createTestUrlBookmark({ id: 'child', title: 'Child' });
    const folder = {
      ...createTestFolderBookmark({
        id: 'folder',
        title: 'Folder',
        children: [child],
      }),
    } as IBookmark;
    setupChromeBookmarks([createTestUrlBookmark({ id: 'top' }), folder]);

    browser.bookmarks.update([createTestUrlBookmark({ id: 'top' })]);

    const removeCalls = popup.webContents.send.mock.calls.filter(
      (c) => c[0] === 'extensions:crx-event:bookmarks.onRemoved',
    );
    const removedIds = removeCalls.map((c) => c[1].id);
    expect(removedIds).toContain('folder');
    expect(removedIds).toContain('child');
  });

  test('emits onCreated when a bookmark appears via update()', () => {
    setupChromeBookmarks([createTestUrlBookmark({ id: 'a' })]);

    browser.bookmarks.update([
      createTestUrlBookmark({ id: 'a' }),
      createTestUrlBookmark({ id: 'b' }),
    ]);

    const createdCalls = popup.webContents.send.mock.calls.filter(
      (c) => c[0] === 'extensions:crx-event:bookmarks.onCreated',
    );
    expect(createdCalls).toHaveLength(1);
    expect(createdCalls[0][1].id).toBe('b');
    expect(createdCalls[0][1].bookmark.parentId).toBe('2');
  });

  test('does not emit anything when update() receives the same tree', () => {
    const tree = [createTestUrlBookmark({ id: 'a' }), createTestUrlBookmark({ id: 'b' })];
    setupChromeBookmarks(tree);

    browser.bookmarks.update(tree);

    const bookmarkEvents = popup.webContents.send.mock.calls.filter(
      (c) =>
        c[0] === 'extensions:crx-event:bookmarks.onCreated' ||
        c[0] === 'extensions:crx-event:bookmarks.onRemoved',
    );
    expect(bookmarkEvents).toHaveLength(0);
  });

  test('emits both onCreated and onRemoved for simultaneous add+remove in same update', () => {
    setupChromeBookmarks([createTestUrlBookmark({ id: 'a' }), createTestUrlBookmark({ id: 'b' })]);

    browser.bookmarks.update([
      createTestUrlBookmark({ id: 'a' }),
      createTestUrlBookmark({ id: 'c' }),
    ]);

    const createdCalls = popup.webContents.send.mock.calls.filter(
      (c) => c[0] === 'extensions:crx-event:bookmarks.onCreated',
    );
    const removedCalls = popup.webContents.send.mock.calls.filter(
      (c) => c[0] === 'extensions:crx-event:bookmarks.onRemoved',
    );
    expect(createdCalls.map((c) => c[1].id)).toEqual(['c']);
    expect(removedCalls.map((c) => c[1].id)).toEqual(['b']);
  });

  test('uses folder id as parentId for nested removed bookmarks', () => {
    const folder = {
      ...createTestFolderBookmark({
        id: 'parent-folder',
        title: 'Parent',
        children: [createTestUrlBookmark({ id: 'nested-url', title: 'Nested' })],
      }),
    } as IBookmark;
    setupChromeBookmarks([folder]);

    browser.bookmarks.update([]);

    const removeCalls = popup.webContents.send.mock.calls.filter(
      (c) => c[0] === 'extensions:crx-event:bookmarks.onRemoved',
    );
    const nestedRemoved = removeCalls.find((c) => c[1].id === 'nested-url');
    expect(nestedRemoved).toBeDefined();
    expect(nestedRemoved![1].removeInfo.parentId).toBe('parent-folder');
  });
});

describe('ChromeBookmarks.get', () => {
  let browser: Browser;
  let chromeBookmarks: ChromeBookmarks;
  const fakeWindow = {} as Window;
  const fakeExtension = {} as IExtension;

  beforeEach(() => {
    browser = new Browser();
    chromeBookmarks = new ChromeBookmarks(browser);

    browser.bookmarks.update([
      createTestUrlBookmark({ id: 'url-1', title: 'A' }),
      {
        ...createTestFolderBookmark({
          id: 'folder-1',
          title: 'Folder',
          children: [createTestUrlBookmark({ id: 'url-2', title: 'B' })],
        }),
      },
    ]);
  });

  test('returns the full flat tree when called with no arguments', async () => {
    const result = await chromeBookmarks.get(fakeWindow, fakeExtension);

    const ids = result.map((n) => n.id);
    expect(ids).toContain('url-1');
    expect(ids).toContain('url-2');
    expect(ids).toContain('folder-1');
    expect(ids).toContain('0');
    expect(ids).toContain('2');
  });

  test('returns the full flat tree when called with null (floccus case)', async () => {
    const result = await chromeBookmarks.get(fakeWindow, fakeExtension, null);

    const ids = result.map((n) => n.id);
    expect(ids).toContain('url-1');
    expect(ids).toContain('url-2');
    expect(ids).toContain('folder-1');
  });

  test('returns the full flat tree when called with undefined', async () => {
    const result = await chromeBookmarks.get(fakeWindow, fakeExtension, undefined);

    const ids = result.map((n) => n.id);
    expect(ids).toContain('url-1');
    expect(ids).toContain('url-2');
  });

  test('returns matching node when called with a single id', async () => {
    const result = await chromeBookmarks.get(fakeWindow, fakeExtension, 'url-1');

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('url-1');
  });

  test('returns matching nodes when called with an array of ids', async () => {
    const result = await chromeBookmarks.get(fakeWindow, fakeExtension, ['url-1', 'url-2']);

    expect(result).toHaveLength(2);
    expect(result.map((n) => n.id).sort()).toEqual(['url-1', 'url-2']);
  });

  test('rejects when no id matches', async () => {
    await expect(chromeBookmarks.get(fakeWindow, fakeExtension, 'nonexistent')).rejects.toThrow(
      "Can't find bookmark for id.",
    );
  });
});

describe('ChromeBookmarks.create', () => {
  let browser: Browser;
  let chromeBookmarks: ChromeBookmarks;
  const fakeWindow = {} as Window;
  const fakeExtension = {} as IExtension;

  beforeEach(() => {
    browser = new Browser();
    chromeBookmarks = new ChromeBookmarks(browser);
  });

  test('returns a BookmarkTreeNode with the actual bookmark id (not undefined)', async () => {
    const result = await chromeBookmarks.create(fakeWindow, fakeExtension, {
      parentId: '2',
      title: 'Test Bookmark',
      url: 'https://test.com',
    });

    expect(result).not.toBeNull();
    expect(typeof result!.id).toBe('string');
    expect(result!.id.length).toBeGreaterThan(0);
    expect(result!.title).toBe('Test Bookmark');
    expect(result!.url).toBe('https://test.com');
  });

  test('returns the parentId passed by the caller (not the mapped one)', async () => {
    const result = await chromeBookmarks.create(fakeWindow, fakeExtension, {
      parentId: '2',
      title: 'Test Bookmark',
      url: 'https://test.com',
    });

    expect(result!.parentId).toBe('2');
  });

  test('returns the parentId for items nested in a user folder', async () => {
    const folderResult = await chromeBookmarks.create(fakeWindow, fakeExtension, {
      parentId: '2',
      title: 'Folder 1',
    });

    expect(folderResult).not.toBeNull();
    const folderId = folderResult!.id;

    const urlResult = await chromeBookmarks.create(fakeWindow, fakeExtension, {
      parentId: folderId,
      title: 'Nested URL',
      url: 'https://nested.com',
    });

    expect(urlResult).not.toBeNull();
    expect(urlResult!.parentId).toBe(folderId);
  });

  test('creates in the other bookmarks folder when parentId is missing', async () => {
    const result = await chromeBookmarks.create(fakeWindow, fakeExtension, {
      title: 'Test',
      url: 'https://test.com',
    });

    expect(result.parentId).toBe('2');
  });

  test('accepts a bookmark without title', async () => {
    const result = await chromeBookmarks.create(fakeWindow, fakeExtension, {
      parentId: '2',
      url: 'https://test.com',
    });

    expect(result.title).toBe('');
  });

  test('rejects an invalid url and an unknown parent', async () => {
    await expect(
      chromeBookmarks.create(fakeWindow, fakeExtension, { title: 'x', url: 'nope' }),
    ).rejects.toThrow('Invalid URL.');
    await expect(
      chromeBookmarks.create(fakeWindow, fakeExtension, { title: 'x', parentId: 'nope' }),
    ).rejects.toThrow("Can't find parent bookmark for id.");
  });

  test('returns the created folder with empty children', async () => {
    const result = await chromeBookmarks.create(fakeWindow, fakeExtension, {
      parentId: '2',
      title: 'Empty Folder',
    });

    expect(result).not.toBeNull();
    expect(result!.children).toEqual([]);
  });
});

describe('ChromeBookmarks parentId mapping', () => {
  let browser: Browser;
  let chromeBookmarks: ChromeBookmarks;
  const fakeWindow = {} as Window;
  const fakeExtension = {} as IExtension;

  beforeEach(() => {
    browser = new Browser();
    chromeBookmarks = new ChromeBookmarks(browser);

    browser.bookmarks.update([
      createTestUrlBookmark({ id: 'url-root', title: 'Top URL' }),
      {
        ...createTestFolderBookmark({
          id: 'folder-x',
          title: 'Folder X',
          children: [createTestUrlBookmark({ id: 'url-nested', title: 'Nested URL' })],
        }),
      },
    ]);
  });

  test('getTree() exposes items directly under root with parentId=OTHER_ID', async () => {
    const tree = await chromeBookmarks.getTree(fakeWindow, fakeExtension);
    const root = tree[0];
    const other = root.children!.find((c) => c.id === '2')!;

    const topUrl = other.children!.find((c) => c.id === 'url-root')!;
    const folderX = other.children!.find((c) => c.id === 'folder-x')!;

    expect(topUrl.parentId).toBe('2');
    expect(folderX.parentId).toBe('2');
  });

  test('getTree() preserves folder hierarchy: nested items have parentId=folder id', async () => {
    const tree = await chromeBookmarks.getTree(fakeWindow, fakeExtension);
    const folderX = tree[0]
      .children!.find((c) => c.id === '2')!
      .children!.find((c) => c.id === 'folder-x')!;
    const nested = folderX.children!.find((c) => c.id === 'url-nested')!;

    expect(nested.parentId).toBe('folder-x');
  });

  test('getSubTree(OTHER_ID) returns items with parentId=OTHER_ID', async () => {
    const subtree = await chromeBookmarks.getSubTree(fakeWindow, fakeExtension, '2');
    const other = subtree[0];

    const topUrl = other.children!.find((c) => c.id === 'url-root')!;
    const folderX = other.children!.find((c) => c.id === 'folder-x')!;

    expect(topUrl.parentId).toBe('2');
    expect(folderX.parentId).toBe('2');
  });

  test('get() flattens the tree preserving the correct parentId for each node', async () => {
    const flat = await chromeBookmarks.get(fakeWindow, fakeExtension);

    const topUrl = flat.find((n) => n.id === 'url-root')!;
    const folderX = flat.find((n) => n.id === 'folder-x')!;
    const nested = flat.find((n) => n.id === 'url-nested')!;

    expect(topUrl.parentId).toBe('2');
    expect(folderX.parentId).toBe('2');
    expect(nested.parentId).toBe('folder-x');
  });
});

describe('ChromeBookmarks editing', () => {
  let browser: Browser;
  let api: ChromeBookmarks;
  const emitted: [string, Record<string, unknown>][] = [];

  const titles = async (id: string) =>
    (await api.getChildren(null, testExtension, id)).map((node) => node.title);
  const url = (title: string) =>
    createTestUrlBookmark({ id: title, title, url: `https://${title}.com/` });

  beforeEach(() => {
    browser = new Browser();
    api = new ChromeBookmarks(browser);
    browser.bookmarks.update([
      createTestFolderBookmark({
        id: 'one',
        title: 'one',
        children: [url('a'), url('b'), url('c')],
      } as Partial<IBookmark>),
      createTestFolderBookmark({ id: 'two', title: 'two' }),
      url('d'),
    ]);
    emitted.length = 0;
    vi.spyOn(browser.extensions.chrome.events, 'emit').mockImplementation((name, params) => {
      emitted.push([name, params as Record<string, unknown>]);
    });
  });

  test('finds a folder that is not the first one', async () => {
    const [node] = await api.getSubTree(null, testExtension, 'two');
    expect(node.id).toBe('two');
  });

  test('reorders children one by one and only reports the moved ones', async () => {
    await api.move(null, testExtension, 'c', { parentId: 'one', index: 0 });

    expect(await titles('one')).toEqual(['c', 'a', 'b']);
    expect(emitted).toEqual([
      [
        'bookmarks.onMoved',
        { id: 'c', moveInfo: { parentId: 'one', index: 0, oldParentId: 'one', oldIndex: 2 } },
      ],
    ]);
  });

  test('counts the index before taking the bookmark out, like Chrome', async () => {
    await api.move(null, testExtension, 'a', { parentId: 'one', index: 1 });
    expect(await titles('one')).toEqual(['a', 'b', 'c']);

    await api.move(null, testExtension, 'a', { parentId: 'one', index: 2 });
    expect(await titles('one')).toEqual(['b', 'a', 'c']);
  });

  test('moves to the end of another folder by default', async () => {
    const moved = await api.move(null, testExtension, 'a', { parentId: 'two' });

    expect(moved.parentId).toBe('two');
    expect(await titles('one')).toEqual(['b', 'c']);
    expect(await titles('two')).toEqual(['a']);
  });

  test('refuses to move a folder into itself or a descendant', async () => {
    await api.move(null, testExtension, 'two', { parentId: 'one' });
    await expect(api.move(null, testExtension, 'one', { parentId: 'two' })).rejects.toThrow();
    await expect(api.move(null, testExtension, 'one', { parentId: 'one' })).rejects.toThrow();
  });

  test('keeps the bookmarks bar apart from the other bookmarks', async () => {
    await api.create(null, testExtension, { parentId: '1', title: 'bar', url: 'https://bar.com/' });

    expect(await titles('1')).toEqual(['bar']);
    expect(await titles('2')).toEqual(['one', 'two', 'd']);
    expect(emitted.map(([name]) => name)).toEqual(['bookmarks.onCreated']);
  });

  test('ignores the stored bookmarks bar when it computes positions', async () => {
    browser.bookmarks.update([
      createTestFolderBookmark({ id: '1', title: 'bar' }),
      ...browser.bookmarks.all,
    ]);
    await api.move(null, testExtension, 'd', { parentId: '2', index: 0 });

    expect(await titles('2')).toEqual(['d', 'one', 'two']);
  });

  test('updates title and url', async () => {
    await api.update(null, testExtension, 'a', { title: 'A', url: 'https://new.com/' });

    const [node] = await api.get(null, testExtension, 'a');
    expect(node).toMatchObject({ title: 'A', url: 'https://new.com/' });
    expect(emitted).toEqual([
      ['bookmarks.onChanged', { id: 'a', changeInfo: { title: 'A', url: 'https://new.com/' } }],
    ]);
  });

  test('only removeTree removes a folder with bookmarks', async () => {
    await expect(api.remove(null, testExtension, 'one')).rejects.toThrow('non-empty');
    await api.removeTree(null, testExtension, 'one');

    expect(await titles('2')).toEqual(['two', 'd']);
  });

  test('never modifies the permanent folders', async () => {
    await expect(api.removeTree(null, testExtension, '2')).rejects.toThrow();
    await expect(api.update(null, testExtension, '1', { title: 'x' })).rejects.toThrow();
    await expect(api.create(null, testExtension, { parentId: '0', title: 'x' })).rejects.toThrow();
  });

  test('searches by exact url and by words', async () => {
    const byUrl = await api.search(null, testExtension, { url: 'https://a.com' });
    const byWords = await api.search(null, testExtension, 'B.com');

    expect(byUrl.map((n) => n.id)).toEqual(['a']);
    expect(byWords.map((n) => n.id)).toEqual(['b']);
  });
});
