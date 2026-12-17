import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Browser, partitions, type Tab } from '@/core';

describe('RendererFrom.tabHistory', () => {
  let browser: Browser;
  let tab: Tab;

  beforeEach(async () => {
    browser = new Browser();
    partitions.init();
    browser.createWindow(1, { withDesktops: true });
    tab = (await browser.openURL('http://example.com'))!.tab;
    vi.spyOn(browser.favicons, 'findFaviconByUrl').mockReturnValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockHistory(entries: { title: string; url: string }[], activeIndex: number) {
    const { navigationHistory } = tab.webContents;
    vi.spyOn(navigationHistory, 'getAllEntries').mockReturnValue(entries);
    vi.spyOn(navigationHistory, 'getActiveIndex').mockReturnValue(activeIndex);
  }

  const pages = ['A', 'B', 'C', 'D', 'E'].map((title) => ({
    title,
    url: `https://${title.toLowerCase()}.com/`,
  }));

  test('lists the previous pages from the nearest to the oldest', () => {
    mockHistory(pages, 2);
    expect(browser.renderer.tabHistory(tab, 'back')).toEqual([
      { index: 1, title: 'B', url: 'https://b.com/', favicon: null },
      { index: 0, title: 'A', url: 'https://a.com/', favicon: null },
    ]);
  });

  test('lists the next pages from the nearest to the farthest', () => {
    mockHistory(pages, 2);
    expect(browser.renderer.tabHistory(tab, 'forward').map(({ index }) => index)).toEqual([3, 4]);
  });

  test('skips blank entries and keeps the original index', () => {
    mockHistory([pages[0], { title: '', url: 'about:blank' }, pages[1], pages[2]], 3);
    expect(browser.renderer.tabHistory(tab, 'back').map(({ index }) => index)).toEqual([2, 0]);
  });

  test('uses the URL when there is no title and includes the favicon', () => {
    vi.spyOn(browser.favicons, 'findFaviconByUrl').mockReturnValue({
      toDataURL: () => 'data:image/png;base64,AA',
    } as never);
    mockHistory([{ title: '', url: 'https://a.com/' }, pages[1]], 1);
    expect(browser.renderer.tabHistory(tab, 'back')).toEqual([
      {
        index: 0,
        title: 'https://a.com/',
        url: 'https://a.com/',
        favicon: 'data:image/png;base64,AA',
      },
    ]);
  });

  test('limits the number of entries to the nearest ones', () => {
    mockHistory(
      Array.from({ length: 40 }, (_, i) => ({ title: `${i}`, url: `https://a.com/${i}` })),
      39,
    );
    const entries = browser.renderer.tabHistory(tab, 'back');
    expect(entries).toHaveLength(15);
    expect(entries[0].index).toBe(38);
  });
});
