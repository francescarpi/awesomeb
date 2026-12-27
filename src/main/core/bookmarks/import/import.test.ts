import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { EBookmarkType, type IBookmark } from '~/types';
import { knownBrowsers } from './browsers';
import { parseChromiumBookmarks } from './chromium';
import { readFirefoxBookmarks } from './firefox';
import { parseHtmlBookmarks } from './html';
import { mergeBookmarks } from './merge';
import { parseSafariBookmarks } from './safari';
import { detectSources, readSource } from './sources';
import type { IImportedNode } from './types';

const SAFARI_PLIST =
  'YnBsaXN0MDDTAQIDBCsuWENoaWxkcmVuVFN5bmNfEBZXZWJCb29rbWFya0ZpbGVWZXJzaW9upQUKHSAk0gYHCAlVVGl0bGVfEA9XZWJCb29rbWFya1R5cGVXSGlzdG9yeV8QFFdlYkJvb2ttYXJrVHlwZVByb3h50wEGBwscG6IMFNMNDgcPEhNdVVJJRGljdGlvbmFyeVlVUkxTdHJpbmfREBFVdGl0bGVVQXBwbGVfEBZodHRwczovL3d3dy5hcHBsZS5jb20vXxATV2ViQm9va21hcmtUeXBlTGVhZtMBBgcVGhuhFtMNDgcXGRPREBhVU3dpZnRfEBZodHRwczovL3d3dy5zd2lmdC5vcmcvZwBDAGEAZgDpAHMAICYVXxATV2ViQm9va21hcmtUeXBlTGlzdFxCb29rbWFya3NCYXLTAQYHHh8boF1Cb29rbWFya3NNZW510w0OByEjE9EQIlZXZWJLaXRfEBNodHRwczovL3dlYmtpdC5vcmcv0wEGByUqG6Em0w0OBycpE9EQKFVMYXRlcl8QGWh0dHBzOi8vZXhhbXBsZS5jb20vbGF0ZXJfEBVjb20uYXBwbGUuUmVhZGluZ0xpc3TRLC1UZGF0YUJ4eBABAAgADwAYAB0ANgA8AEEARwBZAGEAeAB/AIIAiQCXAKEApACqALAAyQDfAOYA6ADvAPIA+AERASABNgFDAUoBSwFZAWABYwFqAYABhwGJAZABkwGZAbUBzQHQAdUB2AAAAAAAAAIBAAAAAAAAAC8AAAAAAAAAAAAAAAAAAAHa';

const chromiumFile = (children: unknown[]) =>
  JSON.stringify({ roots: { bookmark_bar: { type: 'folder', children } } });

type TOutline = string | [string, TOutline[]];
const outline = (nodes: (IImportedNode | IBookmark)[]): TOutline[] =>
  nodes.map((node) => ('url' in node ? node.url : [node.title, outline(node.children)]));

let home: string;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'awesomeb-import-test-'));
});

afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
});

function write(relative: string, content: string | Buffer): string {
  const file = path.join(home, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

describe('parsers', () => {
  test('Chromium: maps the bar, the other folder and the mobile folder', () => {
    const url = (name: string) => ({
      type: 'url',
      name,
      url: `https://${name}.com/`,
      date_added: '13390000000000000',
    });
    const content = JSON.stringify({
      roots: {
        bookmark_bar: { children: [{ type: 'folder', name: 'Dev', children: [url('a')] }] },
        other: { children: [url('b')] },
        synced: { children: [url('c')] },
      },
    });

    const { bar, other } = parseChromiumBookmarks(content, 'Mobile');

    expect(outline(bar)).toEqual([['Dev', ['https://a.com/']]]);
    expect(outline(other)).toEqual(['https://b.com/', ['Mobile', ['https://c.com/']]]);
    expect(other[0].dateAdded).toBe(1745526400000);
  });

  test('Chromium: rejects a file without roots', () => {
    expect(() => parseChromiumBookmarks('{}', 'Mobile')).toThrow();
  });

  test('Safari: reads the binary plist and leaves out the reading list', () => {
    const { bar, other } = parseSafariBookmarks(Buffer.from(SAFARI_PLIST, 'base64'));

    expect(outline(bar)).toEqual([
      'https://www.apple.com/',
      ['Cafés ☕', ['https://www.swift.org/']],
    ]);
    expect(outline(other).flat()).toContain('https://webkit.org/');
    expect(JSON.stringify([bar, other])).not.toContain('example.com/later');
  });

  test('Safari: rejects anything that is not a binary plist', () => {
    expect(() => parseSafariBookmarks(Buffer.from('<plist></plist>'.repeat(5)))).toThrow();
  });

  test('HTML: reads nested folders, entities and the toolbar folder', () => {
    const { bar, other } = parseHtmlBookmarks(`<!DOCTYPE NETSCAPE-Bookmark-file-1>
      <DL><p>
        <DT><H3 ADD_DATE="1" PERSONAL_TOOLBAR_FOLDER="true">Bar</H3>
        <DL><p>
          <DT><A HREF="https://a.com/?x=1&amp;y=2" ADD_DATE="1700000000">Q&amp;A &#39;x&#39;</A>
          <DT><H3>Dev</H3>
          <DL><p><DT><A HREF="https://b.com/">b</A></DL><p>
        </DL><p>
        <DT><A HREF="https://c.com/" ICON="data:image/png;base64,AA>A">c</A>
      </DL><p>`);

    expect(outline(bar)).toEqual(['https://a.com/?x=1&y=2', ['Dev', ['https://b.com/']]]);
    expect(bar[0]).toMatchObject({ title: "Q&A 'x'", dateAdded: 1700000000000 });
    expect(outline(other)).toEqual(['https://c.com/']);
  });

  test('HTML: rejects a page that is not a bookmarks file', () => {
    expect(() => parseHtmlBookmarks('<p><a href="https://a.com">a</a></p>')).toThrow();
  });

  test('Firefox: reads changes still in the WAL while the browser has the file open', async () => {
    const file = write('places.sqlite', '');
    const database = new DatabaseSync(file);
    database.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT);
      CREATE TABLE moz_bookmarks (id INTEGER PRIMARY KEY, guid TEXT, type INT, fk INT, parent INT,
        position INT, title TEXT, dateAdded INT);
      INSERT INTO moz_places VALUES (1, 'https://a.com/'), (2, 'https://b.com/');
      INSERT INTO moz_bookmarks VALUES
        (2, 'menu________', 2, NULL, 1, 0, 'menu', 1),
        (3, 'toolbar_____', 2, NULL, 1, 1, 'toolbar', 1),
        (6, 'x', 1, 2, 3, 1, 'b', 1700000000000000),
        (7, 'y', 1, 1, 3, 0, 'a', 1700000000000000),
        (8, 'z', 3, NULL, 3, 2, NULL, 1),
        (9, 'w', 2, NULL, 2, 0, 'News', 1),
        (10, 'v', 1, 1, 9, 0, 'a', 1);
    `);
    expect(fs.statSync(`${file}-wal`).size).toBeGreaterThan(0);

    const { bar, other } = await readFirefoxBookmarks(file, 'Mobile');
    database.close();

    expect(outline(bar)).toEqual(['https://a.com/', 'https://b.com/']);
    expect(bar[0].dateAdded).toBe(1700000000000);
    expect(outline(other)).toEqual([
      ['News', ['https://a.com/']],
      ['Mobile', []],
    ]);
  });
});

describe('mergeBookmarks', () => {
  const imported: IImportedNode[] = [
    { title: 'a', url: 'https://a.com/' },
    { title: 'Dev', children: [{ title: '', url: 'https://b.com/' }] },
    { title: 'Dev', children: [{ title: 'c', url: 'https://c.com/' }] },
  ];

  test('importing the same bookmarks again adds nothing', () => {
    const first = mergeBookmarks([], imported);
    const second = mergeBookmarks(first.bookmarks, imported);

    expect(first.added).toBe(3);
    expect(second).toEqual({ bookmarks: first.bookmarks, added: 0 });
  });

  test('keeps the existing bookmarks and adds the new ones to the folder with the same name', () => {
    const existing: IBookmark[] = [
      {
        id: 'dev',
        type: EBookmarkType.Folder,
        title: 'Dev',
        dateAdded: 1,
        children: [
          { id: 'x', type: EBookmarkType.Url, title: 'x', url: 'https://x.com/', dateAdded: 1 },
        ],
      },
    ];

    const { bookmarks, added } = mergeBookmarks(existing, imported.slice(0, 2));

    expect(added).toBe(2);
    expect(bookmarks[0].id).toBe('dev');
    expect(outline(bookmarks)).toEqual([
      ['Dev', ['https://x.com/', 'https://b.com/']],
      'https://a.com/',
    ]);
  });

  test('leaves out internal pages, scripts and the folders that end up empty', () => {
    const { bookmarks, added } = mergeBookmarks(
      [],
      [
        { title: 'x', url: 'javascript:alert(1)' },
        { title: 'y', children: [{ title: 'z', url: 'chrome://settings/' }] },
      ],
    );

    expect({ bookmarks, added }).toEqual({ bookmarks: [], added: 0 });
  });
});

describe('sources', () => {
  const system = () => ({
    platform: 'darwin' as const,
    home,
    env: {},
    appDirectories: [path.join(home, 'Applications')],
  });
  const install = (...names: string[]) => {
    for (const name of names) {
      fs.mkdirSync(path.join(home, 'Applications', `${name}.app`), { recursive: true });
    }
  };
  const support = 'Library/Application Support';

  test('finds nothing when there are no browsers', async () => {
    expect(await detectSources(system())).toEqual([]);
  });

  test('leaves out browsers that are not installed, even if their data is still there', async () => {
    write(`${support}/BraveSoftware/Brave-Browser/Default/Bookmarks`, chromiumFile([]));
    write(`${support}/Microsoft Edge/Default/Bookmarks`, chromiumFile([]));
    install('Microsoft Edge');

    expect((await detectSources(system())).map(({ browser }) => browser)).toEqual([
      'Microsoft Edge',
    ]);
  });

  test('names the profile only when a browser has more than one', async () => {
    write(`${support}/Google/Chrome/Default/Bookmarks`, chromiumFile([]));
    write(`${support}/Google/Chrome/Profile 1/Bookmarks`, chromiumFile([]));
    write(
      `${support}/Google/Chrome/Local State`,
      JSON.stringify({ profile: { info_cache: { Default: { name: 'Home' } } } }),
    );
    write(`${support}/Firefox/Profiles/ab.default/places.sqlite`, '');
    write('Library/Safari/Bookmarks.plist', '');
    install('Google Chrome', 'Firefox', 'Safari');

    const sources = await detectSources(system());

    expect(sources.map(({ browser, profile }) => [browser, profile])).toEqual([
      ['Google Chrome', 'Home'],
      ['Google Chrome', 'Profile 1'],
      ['Firefox', null],
      ['Safari', null],
    ]);
  });

  test('reads the local and the account bookmarks of a Chromium profile', async () => {
    const node = (name: string) => ({ type: 'url', name, url: `https://${name}.com/` });
    write(`${support}/Google/Chrome/Default/Bookmarks`, chromiumFile([node('a')]));
    write(`${support}/Google/Chrome/Default/AccountBookmarks`, chromiumFile([node('b')]));
    install('Google Chrome');

    const [source] = await detectSources(system());
    const result = await readSource(source, 'Mobile');

    expect(result.map(({ bar }) => outline(bar))).toEqual([['https://a.com/'], ['https://b.com/']]);
  });

  test('uses the folders of each system', () => {
    const chrome = (platform: NodeJS.Platform, env = {}) =>
      knownBrowsers({ platform, home: '/home/me', env, appDirectories: [] })[0].directories[0];

    expect(chrome('linux')).toBe('/home/me/.config/google-chrome');
    expect(chrome('win32', { LOCALAPPDATA: '/local' })).toBe('/local/Google/Chrome/User Data');
  });
});
