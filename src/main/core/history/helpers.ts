import { type WebContents, type NavigationEntry } from 'electron';
import type { ISessionHistoryTab } from './schemes';

type TSessionEntry = NavigationEntry & { visitedAt?: number };

export function sanitizeHistory(
  wc: WebContents,
  visits: (number | undefined)[] = [],
  maxEntries = 50,
): { index: number; entries: TSessionEntry[] } {
  // Create a deep copy of the navigation entries to avoid mutating the original objects
  let entries: TSessionEntry[] = wc.navigationHistory
    .getAllEntries()
    .map((entry, i) =>
      visits[i] === undefined ? { ...entry } : { ...entry, visitedAt: visits[i] },
    );

  // Remove 'about:blank' entries
  entries = entries.filter((e) => e.url !== 'about:blank');

  // Remove duplicate consecutive entries
  const filtered: TSessionEntry[] = [];
  for (const e of entries) {
    if (filtered.length === 0) {
      filtered.push(e);
    } else {
      const prev = filtered[filtered.length - 1];
      if (prev.url !== e.url) filtered.push(e);
    }
  }
  entries = filtered;

  // Limit to maxEntries
  let index = wc.navigationHistory.getActiveIndex();
  if (entries.length > maxEntries) {
    const sliceStart = entries.length - maxEntries;
    entries = entries.slice(sliceStart);
    index = Math.max(0, index - sliceStart);
  }

  // Last validation of index
  if (index < 0) index = 0;
  if (index >= entries.length) index = Math.max(0, entries.length - 1);

  return { index, entries };
}

export function appendHistoryEntry(history: ISessionHistoryTab, url: string): ISessionHistoryTab {
  if (history.entries[history.index]?.url === url) {
    return history;
  }

  const entries = [...history.entries.slice(0, history.index + 1), { url, title: '' }];
  return { index: entries.length - 1, entries };
}

export function historyVisits(history: ISessionHistoryTab): (number | undefined)[] {
  return history.entries.map(({ visitedAt }) => visitedAt);
}

export function navigationEntries(history: ISessionHistoryTab): NavigationEntry[] {
  return history.entries.map(({ visitedAt: _visitedAt, ...entry }) => entry);
}
