import type { IWinDesConTab, TDesktopId, TWindowId } from '~/types';
import type { Desktop, Window } from '@/core';

const GROUP_ID_WINDOW_FACTOR = 1000;

export const NO_GROUP_ID = -1;

export function isGroup(desktop: Desktop): boolean {
  return desktop.longName !== null;
}

export function groupIdOf(window: Window, desktop: Desktop): number {
  return isGroup(desktop) ? window.id * GROUP_ID_WINDOW_FACTOR + desktop.id : NO_GROUP_ID;
}

export function parseGroupId(groupId: number): { windowId: TWindowId; desktopId: TDesktopId } {
  return {
    windowId: Math.floor(groupId / GROUP_ID_WINDOW_FACTOR),
    desktopId: groupId % GROUP_ID_WINDOW_FACTOR,
  };
}

export function tabToChromeTab(tabData: IWinDesConTab, index: number): chrome.tabs.Tab {
  const { window, desktop, tab } = tabData;
  const active = window.visibleSelectedTab?.tab.id === tab.id;
  return {
    status: tab.suspended ? 'unloaded' : tab.loading ? 'loading' : 'complete',
    index,
    openerTabId: tab.parentTab ? tab.parentTab.id : undefined,
    title: tab.title,
    url: tab.url || undefined,
    highlighted: active,
    windowId: window.id,
    active,
    favIconUrl: tab.favicon || undefined,
    frozen: false,
    id: tab.id,
    incognito: tab.partition.private,
    selected: active,
    discarded: tab.suspended,
    autoDiscardable: false,
    sessionId: tab.partition.id,
    groupId: groupIdOf(window, desktop),
    lastAccessed: tab.lastAccessed,
    pinned: false,
  };
}

export function longestIncreasingSubsequence(values: number[]): Set<number> {
  const tails: number[] = [];
  const previous: number[] = [];

  values.forEach((value, position) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (values[tails[middle]] < value) low = middle + 1;
      else high = middle;
    }
    previous[position] = low > 0 ? tails[low - 1] : -1;
    tails[low] = position;
  });

  const kept = new Set<number>();
  let position = tails.at(-1) ?? -1;
  while (position !== -1) {
    kept.add(position);
    position = previous[position];
  }
  return kept;
}
