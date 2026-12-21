import { Browser, Window } from '@/core';
import { tabToChromeTab } from './helpers';
import { canAccessUrl, hasApiPermission } from './access';
import { partitions } from '@/core';
import type { TExtensionId, IExtension, TTabId } from '~/types';
import { ITabUpdate } from './types';
import log from 'electron-log';

const scopeLog = log.scope('ChromeTabs');

const supportedTabURLProtocols = new Set(['http:', 'https:', 'about:', 'chrome-extension:']);

export function buildTabURL(extensionId: TExtensionId, url: string | undefined): string | null {
  const extensionURL = new URL(`chrome-extension://${extensionId}/`);

  let parsedURL: URL;
  try {
    parsedURL = new URL(url ?? '', extensionURL);
  } catch {
    return null;
  }

  if (!supportedTabURLProtocols.has(parsedURL.protocol)) {
    return null;
  }

  return parsedURL.toString();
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

export class ChromeTabs {
  constructor(private readonly _browser: Browser) {}

  async query(
    window: Window,
    extension: IExtension,
    props: chrome.tabs.QueryInfo,
  ): Promise<chrome.tabs.Tab[]> {
    const tabs = (
      props.currentWindow
        ? window.tabs.filter((t) => !window.isDesktopLocked(t.desktop))
        : this._browser.tabs.filter((t) => this._browser.isTabAccessible(t))
    ).filter((t) => t.tab.partition !== partitions.private);
    const selectedTab = window.visibleSelectedTab;

    let response = tabs.map((tabData, idx) =>
      visibleTab(
        extension,
        tabToChromeTab(window, tabData, idx, tabData.tab.id === selectedTab?.tab.id),
      ),
    );

    if (props.active) {
      response = response.filter((t) => t.active);
    }

    return response;
  }

  async create(
    window: Window,
    extension: IExtension,
    props: chrome.tabs.CreateProperties,
  ): Promise<chrome.tabs.Tab | undefined> {
    const selectedTab = window.selectedTab;
    if (!selectedTab) {
      scopeLog.warn('No selected tab found in focused window for creating a new tab');
      return undefined;
    }

    const url = buildTabURL(extension.id, props.url);
    if (!url) {
      scopeLog.warn('Unsupported or invalid tab URL:', props.url);
      return undefined;
    }

    const partition = selectedTab.tab.partition;
    const response = await this._browser.openURL(url, {
      partitionId: partition === partitions.private ? partitions.default.id : partition.id,
      selectTab: true,
    });

    if (!response) {
      scopeLog.warn('Failed to create a new tab with url:', url);
      return undefined;
    }

    this._browser.extensions.closePopup(window);

    return visibleTab(
      extension,
      tabToChromeTab(
        window,
        { desktop: selectedTab.desktop, tabContainer: response.tabContainer, tab: response.tab },
        window.tabs.length - 1,
        false,
      ),
    );
  }

  async update(window: Window, _extension: IExtension, props: ITabUpdate) {
    if (props.active) {
      this._browser.extensions.closePopup(window);
      window.selectTab(props.tabId);
    }
  }

  async reload(
    window: Window,
    _extension: IExtension,
    props: { tabData?: TTabId | chrome.tabs.ReloadProperties },
  ): Promise<void> {
    const tab =
      props.tabData && typeof props.tabData === 'number'
        ? window.getTab(props.tabData)
        : window.selectedTab;

    if (!tab) {
      scopeLog.warn(`No tab found  for updating`);
      return;
    }

    tab.tab.reload();
  }

  async getCurrent(_window: Window, extension: IExtension): Promise<chrome.tabs.Tab | undefined> {
    const selected = this._browser.selectedTab;
    if (
      !selected ||
      !this._browser.isTabAccessible(selected) ||
      selected.tab.partition === partitions.private
    ) {
      return undefined;
    }
    return visibleTab(extension, tabToChromeTab(selected.window, selected, 0, true));
  }
}
