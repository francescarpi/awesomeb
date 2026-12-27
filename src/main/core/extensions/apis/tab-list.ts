import { Browser, partitions, Partition, Window } from '@/core';
import type { IExtension, IWinDesConTab, TTabId } from '~/types';
import { canAccessUrl, hasApiPermission } from './access';
import { tabToChromeTab } from './helpers';
import type { IApiContext } from './types';

export interface IListedTab {
  data: IWinDesConTab;
  index: number;
}

export function visibleTab(extension: IExtension, tab: chrome.tabs.Tab): chrome.tabs.Tab {
  if (
    hasApiPermission(extension, 'tabs') ||
    canAccessUrl(extension, tab.url) ||
    (tab.active && hasApiPermission(extension, 'activeTab'))
  ) {
    return tab;
  }
  const {
    url: _url,
    title: _title,
    favIconUrl: _favIconUrl,
    pendingUrl: _pendingUrl,
    ...rest
  } = tab;
  return rest;
}

export function listWindowTabs(window: Window): IListedTab[] {
  return window.tabs
    .filter(({ desktop, tab }) => {
      return (
        !window.isDesktopLocked(desktop) &&
        !tab.isClosed &&
        !tab.isTabPreview &&
        tab.partition !== partitions.private
      );
    })
    .map((entry, index) => ({ data: { window, ...entry }, index }));
}

export function listTabs(browser: Browser): IListedTab[] {
  return browser.windows.flatMap((window) => listWindowTabs(window));
}

export function findTab(browser: Browser, id: TTabId): IListedTab {
  const window = browser.getTab(id)?.window;
  const found = window && listWindowTabs(window).find(({ data }) => data.tab.id === id);
  if (!found) {
    throw new Error(`No tab with id: ${id}.`);
  }
  return found;
}

export function chromeTab(extension: IExtension, { data, index }: IListedTab): chrome.tabs.Tab {
  return visibleTab(extension, tabToChromeTab(data, index));
}

export function partitionOf(context: IApiContext | undefined, window: Window): Partition {
  const own = partitions.allForExtensions.find(({ ses }) => ses === context?.ses);
  if (own) return own;
  const selected = window.selectedTab?.tab.partition;
  return selected && partitions.allForExtensions.includes(selected) ? selected : partitions.default;
}

export function resolveWindow(
  browser: Browser,
  current: Window,
  windowId: number | null | undefined,
): Window {
  if (windowId == null || windowId === -2) return current;
  const window = browser.getWindow(windowId);
  if (!window) {
    throw new Error(`No window with id: ${windowId}.`);
  }
  return window;
}
