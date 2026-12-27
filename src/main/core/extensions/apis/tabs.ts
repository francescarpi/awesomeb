import { Browser, Window } from '@/core';
import { groupIdOf, isGroup } from './helpers';
import {
  chromeTab,
  findTab,
  listTabs,
  listWindowTabs,
  partitionOf,
  resolveWindow,
  type IListedTab,
} from './tab-list';
import type { TExtensionId, IExtension, TTabId } from '~/types';
import type { IApiContext, ITabUpdate } from './types';
import type { ChromeTabGroups } from './tab-groups';
import { matchesHostPattern } from './access';

export { visibleTab } from './tab-list';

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

function matchesQuery(tab: chrome.tabs.Tab, props: chrome.tabs.QueryInfo): boolean {
  const flags = ['active', 'pinned', 'highlighted', 'discarded', 'status', 'groupId'] as const;
  if (flags.some((flag) => props[flag] != null && props[flag] !== tab[flag])) return false;
  if (props.index != null && props.index !== tab.index) return false;
  if (props.windowType != null && props.windowType !== 'normal') return false;
  if (props.title != null && props.title !== tab.title) return false;
  if (props.url != null) {
    const { url } = tab;
    return url !== undefined && [props.url].flat().some((p) => matchesHostPattern(p, url));
  }
  return true;
}

export class ChromeTabs {
  constructor(
    private readonly _browser: Browser,
    private readonly _groups?: ChromeTabGroups,
  ) {}

  async query(
    window: Window,
    extension: IExtension,
    props: chrome.tabs.QueryInfo | null,
  ): Promise<chrome.tabs.Tab[]> {
    const { currentWindow, lastFocusedWindow, windowId, ...rest } = props ?? {};
    const single = currentWindow || lastFocusedWindow || windowId != null;
    const tabs = single
      ? listWindowTabs(resolveWindow(this._browser, window, windowId))
      : listTabs(this._browser);

    return tabs.map((tab) => chromeTab(extension, tab)).filter((tab) => matchesQuery(tab, rest));
  }

  async get(_window: Window, extension: IExtension, tabId: TTabId): Promise<chrome.tabs.Tab> {
    return chromeTab(extension, findTab(this._browser, tabId));
  }

  async create(
    window: Window,
    extension: IExtension,
    props: chrome.tabs.CreateProperties,
    _callerUrl?: string,
    context?: IApiContext,
  ): Promise<chrome.tabs.Tab> {
    const target = resolveWindow(this._browser, window, props.windowId);
    const url = buildTabURL(extension.id, props.url ?? 'about:blank');
    if (!url) {
      throw new Error(`Unsupported or invalid tab URL: ${props.url}`);
    }

    const active = props.active ?? props.selected ?? true;
    const response = await this._browser.openURL(url, {
      partitionId: partitionOf(context, target).id,
      selectTab: active,
      window: target,
    });
    if (!response) {
      throw new Error(`Failed to create a tab with URL: ${url}`);
    }

    if (active) {
      this._browser.extensions.closePopup(window);
    }
    return this.get(window, extension, response.tab.id);
  }

  async duplicate(window: Window, extension: IExtension, tabId: TTabId): Promise<chrome.tabs.Tab> {
    findTab(this._browser, tabId);
    const duplicated = await this._browser.duplicateTab(tabId);
    if (!duplicated) {
      throw new Error(`Cannot duplicate tab ${tabId}.`);
    }
    return this.get(window, extension, duplicated.tab.id);
  }

  async update(
    window: Window,
    extension: IExtension,
    { tabId, url, active, selected, highlighted, muted }: ITabUpdate,
  ): Promise<chrome.tabs.Tab> {
    const { data } = this._tabOrSelected(window, tabId);
    const { tab } = data;

    if (url != null) {
      const target = buildTabURL(extension.id, url);
      if (!target || tab.isInternal) {
        throw new Error(`Cannot navigate tab ${tab.id} to ${url}`);
      }
      if (tab.suspended) {
        await data.window.selectTab(tab.id);
      }
      void tab.loadURL(target);
    }

    if (muted != null && !tab.isDestroyed && tab.isMuted !== muted) {
      tab.toggleMute();
    }

    if (active || selected || highlighted) {
      this._browser.extensions.closePopup(window);
      await data.window.selectTab(tab.id);
    }

    return this.get(window, extension, tab.id);
  }

  async remove(_window: Window, _extension: IExtension, tabIds: TTabId | TTabId[]): Promise<void> {
    const tabs = [tabIds].flat().map((id) => findTab(this._browser, id));
    for (const { data } of tabs) {
      await this._browser.closeTab(data.tab.id);
      this._groups?.release(data.desktop);
    }
  }

  async move(
    window: Window,
    extension: IExtension,
    tabIds: TTabId | TTabId[],
    { windowId, index }: chrome.tabs.MoveProperties,
  ): Promise<chrome.tabs.Tab | chrome.tabs.Tab[]> {
    const ids = [tabIds].flat();
    ids.forEach((id) => findTab(this._browser, id));

    for (const [offset, id] of ids.entries()) {
      const { data } = findTab(this._browser, id);
      const target = resolveWindow(this._browser, data.window, windowId);
      if (target !== data.window) {
        const desktop = target.fallbackDesktop ?? target.selectedDesktop;
        await this._browser.moveTab(id, `desktop-${desktop.id}`, { window: target });
        this._groups?.release(data.desktop);
      }
      this._place(id, index < 0 ? Number.MAX_SAFE_INTEGER : index + offset);
    }

    const moved = await Promise.all(ids.map((id) => this.get(window, extension, id)));
    return Array.isArray(tabIds) ? moved : moved[0];
  }

  private _place(id: TTabId, index: number): void {
    const { data, index: currentIndex } = findTab(this._browser, id);
    if (currentIndex === index) return;

    const others = listWindowTabs(data.window).filter((entry) => entry.data.tab.id !== id);
    const siblings = others.filter((entry) => entry.data.desktop === data.desktop);
    if (siblings.length === 0) return;

    const local = index - others.indexOf(siblings[0]);
    const next = siblings[Math.max(0, local)];
    this._browser.moveTabToPosition(
      id,
      next
        ? { kind: 'before-tab', targetTabId: next.data.tab.id }
        : { kind: 'after-tab', targetTabId: siblings.at(-1)!.data.tab.id },
    );
    this._browser.eventsChannel.emit(
      'desktop:tabcontainers-order-did-change',
      data.window,
      data.desktop,
    );
  }

  async group(
    window: Window,
    _extension: IExtension,
    { tabIds, groupId, createProperties }: chrome.tabs.GroupOptions,
  ): Promise<number> {
    const tabs = [tabIds ?? []].flat().map((id) => findTab(this._browser, id));
    if (tabs.length === 0) {
      throw new Error('At least one tab is required.');
    }

    const target =
      groupId != null
        ? this._groups!.find(groupId)
        : this._groups!.allocate(
            resolveWindow(
              this._browser,
              createProperties?.windowId == null ? tabs[0].data.window : window,
              createProperties?.windowId,
            ),
          );

    await this._moveToDesktop(tabs, target);
    return groupIdOf(target.window, target.desktop);
  }

  async ungroup(_window: Window, _extension: IExtension, tabIds: TTabId | TTabId[]): Promise<void> {
    for (const tab of [tabIds].flat().map((id) => findTab(this._browser, id))) {
      if (!isGroup(tab.data.desktop)) continue;
      const desktop = this._groups!.ungroupedDesktop(tab.data.window);
      await this._moveToDesktop([tab], { window: tab.data.window, desktop });
    }
  }

  private async _moveToDesktop(
    tabs: IListedTab[],
    { window, desktop }: Pick<IListedTab['data'], 'window' | 'desktop'>,
  ): Promise<void> {
    for (const { data } of tabs) {
      if (data.desktop === desktop) continue;
      await this._browser.moveTab(data.tab.id, `desktop-${desktop.id}`, { window });
      this._groups?.release(data.desktop);
    }
  }

  async reload(
    window: Window,
    _extension: IExtension,
    props: { tabData?: TTabId | chrome.tabs.ReloadProperties | null },
  ): Promise<void> {
    const tabId = typeof props.tabData === 'number' ? props.tabData : undefined;
    this._tabOrSelected(window, tabId).data.tab.reload();
  }

  async getCurrent(_window: Window, extension: IExtension): Promise<chrome.tabs.Tab | undefined> {
    const selected = this._browser.selectedTab;
    const listed =
      selected &&
      listWindowTabs(selected.window).find(({ data }) => data.tab.id === selected.tab.id);
    return listed ? chromeTab(extension, listed) : undefined;
  }

  private _tabOrSelected(window: Window, tabId: TTabId | null | undefined): IListedTab {
    const id = tabId ?? window.visibleSelectedTab?.tab.id;
    if (id === undefined) {
      throw new Error('No current tab.');
    }
    return findTab(this._browser, id);
  }
}
