import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Browser, partitions, visitHistory } from '@/core';
import { flushVisitHistory } from './browser-hooks';

let browser: Browser;

beforeEach(() => {
  flushVisitHistory();
  browser = new Browser();
  partitions.init();
  browser.createWindow(1, { withDesktops: true });
  visitHistory.deleteAll();
});

afterEach(() => {
  flushVisitHistory();
  visitHistory.deleteAll();
});

describe('visit history hooks', () => {
  test('records a page without title so that its url is shown instead', async () => {
    const opened = await browser.openURL('https://slow.com/', { selectTab: true });
    vi.spyOn(opened!.tab, 'pageTitle', 'get').mockReturnValue(null);

    browser.eventsChannel.emit('tab:url-did-change', opened!.tab);
    flushVisitHistory();

    const [item] = visitHistory.getAll();
    expect(item.url).toBe('https://slow.com/');
    expect(item.title).toBeUndefined();
  });

  test('refreshes the history menu when a visit is recorded', () => {
    const invalidateSpy = vi.spyOn(browser, 'invalidateHistoryMenuCache');
    const refreshSpy = vi.spyOn(browser, 'refreshMainMenu').mockResolvedValue();

    visitHistory.addUrl({ url: 'https://a.com/', title: 'A' });

    expect(invalidateSpy).toHaveBeenCalled();
    expect(refreshSpy).toHaveBeenCalled();
  });
});
