import { describe, expect, test } from 'vitest';
import type { WebContents } from 'electron';
import { historyVisits, navigationEntries, sanitizeHistory } from './helpers';

function webContents(urls: string[], activeIndex: number): WebContents {
  return {
    navigationHistory: {
      getAllEntries: () => urls.map((url) => ({ url, title: url })),
      getActiveIndex: () => activeIndex,
    },
  } as unknown as WebContents;
}

describe('history helpers', () => {
  test('sanitizeHistory keeps the visit time of each entry it saves', () => {
    const wc = webContents(
      ['https://a.com/', 'about:blank', 'https://b.com/', 'https://c.com/'],
      3,
    );

    const { entries } = sanitizeHistory(wc, [1000, 2000, undefined, 3000]);

    expect(entries).toEqual([
      { url: 'https://a.com/', title: 'https://a.com/', visitedAt: 1000 },
      { url: 'https://b.com/', title: 'https://b.com/' },
      { url: 'https://c.com/', title: 'https://c.com/', visitedAt: 3000 },
    ]);
  });

  test('splits saved entries into navigation entries and visit times', () => {
    const saved = {
      index: 1,
      entries: [
        { url: 'https://a.com/', title: 'A', visitedAt: 1000 },
        { url: 'https://b.com/', title: 'B' },
      ],
    };

    expect(navigationEntries(saved)).toEqual([
      { url: 'https://a.com/', title: 'A' },
      { url: 'https://b.com/', title: 'B' },
    ]);
    expect(historyVisits(saved)).toEqual([1000, undefined]);
  });
});
