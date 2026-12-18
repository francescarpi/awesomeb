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
      { index: 1, title: 'B', url: 'https://b.com/', visitedAt: null, favicon: null },
      { index: 0, title: 'A', url: 'https://a.com/', visitedAt: null, favicon: null },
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
        visitedAt: null,
        favicon: 'data:image/png;base64,AA',
      },
    ]);
  });

  test('includes the time each entry was last visited', () => {
    vi.useFakeTimers();
    try {
      mockHistory(pages.slice(0, 1), 0);
      vi.setSystemTime(1000);
      tab.recordHistoryVisit();
      mockHistory(pages.slice(0, 2), 1);
      vi.setSystemTime(2000);
      tab.recordHistoryVisit();
      mockHistory(pages.slice(0, 3), 2);
      expect(browser.renderer.tabHistory(tab, 'back').map(({ visitedAt }) => visitedAt)).toEqual([
        2000, 1000,
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  test('forgets the visit times of pruned forward entries', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1000);
      mockHistory(pages.slice(0, 3), 2);
      tab.recordHistoryVisit();
      mockHistory(pages.slice(0, 3), 0);
      tab.recordHistoryVisit();
      mockHistory([pages[0], pages[3]], 1);
      vi.setSystemTime(2000);
      tab.recordHistoryVisit();
      mockHistory([pages[0], pages[3], pages[4]], 2);
      expect(browser.renderer.tabHistory(tab, 'back').map(({ visitedAt }) => visitedAt)).toEqual([
        2000, 1000,
      ]);
      mockHistory([pages[0], pages[3], pages[4]], 0);
      expect(browser.renderer.tabHistory(tab, 'forward').map(({ visitedAt }) => visitedAt)).toEqual(
        [2000, null],
      );
    } finally {
      vi.useRealTimers();
    }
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
