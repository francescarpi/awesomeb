import { Browser, Tab } from '@/core';
import type { TTabId } from '~/types';
import type { ChromeEvents } from './events';
import type { ChromeTabGroups } from './tab-groups';
import { groupIdOf, longestIncreasingSubsequence } from './helpers';
import { chromeTab, listTabs, type IListedTab } from './tab-list';

interface ITabState {
  windowId: number;
  groupId: number;
  index: number;
}

interface ISnapshot {
  tabs: Map<TTabId, ITabState>;
  active: Map<number, TTabId>;
  groups: Map<number, chrome.tabGroups.TabGroup>;
}

const LAYOUT_EVENTS = [
  'browser:url-opened',
  'browser:tab-did-move',
  'browser:tab-did-replace',
  'desktop:name-did-change',
  'desktop:tabcontainers-order-did-change',
  'tabcontainer:did-unsplit',
  'tabcontainer:tabs-order-did-change',
  'tabpreview:accepted',
  'tabpreview:split',
  'window:desktop-did-relock',
  'window:desktop-did-remove',
  'window:desktop-lock-did-change',
  'window:desktops-order-did-change',
  'window:selected-desktop-did-change',
  'window:selected-tab-did-change',
  'window:tab-did-close',
];

export class ChromeTabEvents {
  private _snapshot: ISnapshot | null = null;
  private _scheduled = false;

  constructor(
    private readonly browser: Browser,
    private readonly groups: ChromeTabGroups,
    private readonly events: ChromeEvents,
    private readonly onTabRemoved: (tabId: TTabId) => void,
  ) {}

  register(): void {
    const { eventsChannel } = this.browser;
    for (const event of LAYOUT_EVENTS) {
      eventsChannel.on(event, () => this.schedule());
    }
    eventsChannel.on('tab:url-did-change', (tab: Tab) => {
      this.updated(tab, (chromeTab) => ({ url: chromeTab.url }));
    });
    eventsChannel.on('tab:title-did-change', (tab: Tab) => {
      this.updated(tab, (chromeTab) => ({ title: chromeTab.title }));
    });
    eventsChannel.on('tab:favicon-did-change', (tab: Tab) => {
      this.updated(tab, (chromeTab) => ({ favIconUrl: chromeTab.favIconUrl }));
    });
    eventsChannel.on('tab:loading-did-change', (tab: Tab) => {
      this.updated(tab, (chromeTab) => ({ status: chromeTab.status }));
    });
  }

  prime(): void {
    this._snapshot ??= this.take(listTabs(this.browser));
  }

  private updated(tab: Tab, changes: (tab: chrome.tabs.Tab) => object): void {
    if (!this.events.hasSubscribers('tabs.onUpdated')) return;
    const listed = listTabs(this.browser).find(({ data }) => data.tab === tab);
    if (!listed) return;

    this.events.emit('tabs.onUpdated', (extension) => {
      const visible = chromeTab(extension, listed);
      return { tabId: tab.id, changeInfo: changes(visible), tab: visible };
    });
  }

  private schedule(): void {
    if (this._scheduled) return;
    this._scheduled = true;
    setImmediate(() => {
      this._scheduled = false;
      this.flush();
    });
  }

  private take(listed: IListedTab[]): ISnapshot {
    const tabs = new Map<TTabId, ITabState>();
    const active = new Map<number, TTabId>();
    for (const { data, index } of listed) {
      const { window, tab } = data;
      tabs.set(tab.id, {
        windowId: window.id,
        groupId: groupIdOf(window, data.desktop),
        index,
      });
      if (window.visibleSelectedTab?.tab.id === tab.id) active.set(window.id, tab.id);
    }
    const groups = new Map(
      this.groups.list().map((group) => {
        const chromeGroup = this.groups.toChromeGroup(group);
        return [chromeGroup.id, chromeGroup];
      }),
    );
    return { tabs, active, groups };
  }

  flush(): void {
    const listed = listTabs(this.browser);
    const before = this._snapshot;
    const after = this.take(listed);
    this._snapshot = after;
    if (!before) return;

    this.emitGroups(before, after);
    this.emitRemoved(before, after);

    const siblings = new Map<number, IListedTab[]>();
    for (const entry of listed) {
      const { id } = entry.data.tab;
      const state = after.tabs.get(id)!;
      const previous = before.tabs.get(id);
      if (!previous) {
        this.events.emit('tabs.onCreated', (extension) => ({ tab: chromeTab(extension, entry) }));
        continue;
      }
      if (previous.windowId !== state.windowId) {
        this.events.emit('tabs.onDetached', {
          tabId: id,
          detachInfo: { oldWindowId: previous.windowId, oldPosition: previous.index },
        });
        this.events.emit('tabs.onAttached', {
          tabId: id,
          attachInfo: { newWindowId: state.windowId, newPosition: state.index },
        });
      } else {
        siblings.set(state.windowId, [...(siblings.get(state.windowId) ?? []), entry]);
      }
      if (previous.groupId !== state.groupId) {
        this.events.emit('tabs.onUpdated', (extension) => ({
          tabId: id,
          changeInfo: { groupId: state.groupId },
          tab: chromeTab(extension, entry),
        }));
      }
    }

    for (const [windowId, entries] of siblings) {
      const positions = entries.map(({ data }) => before.tabs.get(data.tab.id)!.index);
      const kept = longestIncreasingSubsequence(positions);
      entries.forEach(({ data, index }, position) => {
        if (kept.has(position)) return;
        this.events.emit('tabs.onMoved', {
          tabId: data.tab.id,
          moveInfo: { windowId, fromIndex: positions[position], toIndex: index },
        });
      });
    }

    for (const [windowId, tabId] of after.active) {
      if (before.active.get(windowId) === tabId) continue;
      this.events.emit('tabs.onActivated', { activeInfo: { tabId, windowId } });
    }
  }

  private emitRemoved(before: ISnapshot, after: ISnapshot): void {
    const openWindows = new Set(this.browser.windows.map((window) => window.id));
    for (const [tabId, { windowId }] of before.tabs) {
      if (after.tabs.has(tabId)) continue;
      this.onTabRemoved(tabId);
      this.events.emit('tabs.onRemoved', {
        tabId,
        removeInfo: { windowId, isWindowClosing: !openWindows.has(windowId) },
      });
    }
  }

  private emitGroups(before: ISnapshot, after: ISnapshot): void {
    const options = { permission: 'tabGroups' };
    for (const [id, group] of after.groups) {
      const previous = before.groups.get(id);
      if (!previous) {
        this.events.emit('tabGroups.onCreated', { group }, options);
      } else if (previous.title !== group.title) {
        this.events.emit('tabGroups.onUpdated', { group }, options);
      }
    }
    for (const [id, group] of before.groups) {
      if (!after.groups.has(id)) {
        this.events.emit('tabGroups.onRemoved', { group }, options);
      }
    }
  }
}
