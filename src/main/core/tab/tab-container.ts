import { IConTab, ISplitSizes, TSplitDividerId, TTabContainerId, TTabId } from '~/types';
import { SPLIT_DEFAULT_SIZE, SPLIT_MAX_SIZE, SPLIT_MIN_SIZE } from '~/constants';
import { Tab } from './tab';
import { ITabContainerProps, ITabProps } from './types';
import { Browser } from '@/core';
import { Layouts, LayoutBase } from './layouts';

export class TabContainer {
  private _divider: boolean;
  private readonly _tabs: Map<TTabId, Tab> = new Map();
  private _selectedTabId: TTabId | null = null;
  private _layout: LayoutBase = Layouts['vertical'];
  private _splitSizes: ISplitSizes = { primary: SPLIT_DEFAULT_SIZE, secondary: SPLIT_DEFAULT_SIZE };

  private readonly _children: Map<TTabContainerId, TabContainer> = new Map();
  private _childrenCollapsed = false;

  private _parent: TabContainer | null = null;

  constructor(
    public readonly browser: Browser,
    public readonly id: TTabContainerId,
    props?: ITabContainerProps,
  ) {
    this._divider = props?.divider ?? false;
    this._childrenCollapsed = props?.childrenCollapsed ?? false;
  }

  get tabs(): Tab[] {
    return Array.from(this._tabs.values());
  }

  createTab(id: TTabId, props: ITabProps): Tab {
    const tab = new Tab(this.browser, id, props);

    this.addTab(tab);

    return tab;
  }

  addTab(tab: Tab) {
    this._tabs.set(tab.id, tab);
  }

  replaceTab(tabId: TTabId, replacement: Tab): boolean {
    if (!this._tabs.has(tabId) || (replacement.id !== tabId && this._tabs.has(replacement.id))) {
      return false;
    }

    const selected = this._selectedTabId === tabId;
    const tabs = this.tabs;
    const index = tabs.findIndex((tab) => tab.id === tabId);
    tabs[index] = replacement;

    // Rebuild the Map so the replacement keeps the original insertion order.
    this._tabs.clear();
    for (const tab of tabs) {
      this._tabs.set(tab.id, tab);
    }

    if (selected) {
      this._selectedTabId = replacement.id;
    }

    return true;
  }

  get divider(): boolean {
    return this._divider;
  }

  setDivider(divider: boolean) {
    if (this._divider === divider) {
      return;
    }
    this._divider = divider;
    this.browser.eventsChannel.emit('tabcontainer:divider-did-change', this);
  }

  get selectedTab(): Tab | null {
    if (this._selectedTabId === null) {
      return null;
    }
    return this._tabs.get(this._selectedTabId) || null;
  }

  getTab(id: TTabId): Tab | null {
    return this._tabs.get(id) || null;
  }

  selectTab(id: TTabId | null): Tab | null {
    if (id === null) {
      this._selectedTabId = null;
      return null;
    }

    if (this._selectedTabId === id) {
      return this._tabs.get(id) || null;
    }

    const tab = this._tabs.get(id) || null;
    if (tab) {
      this._selectedTabId = id;
    }

    return tab;
  }

  deleteTab(id: TTabId): boolean {
    const tab = this._tabs.get(id);
    if (!tab) {
      return false;
    }

    this._tabs.delete(id);

    if (this._selectedTabId === id) {
      this._selectedTabId = null;
    }

    return true;
  }

  moveTabToIndex(tabId: TTabId, index: number): boolean {
    const tabs = this.tabs;
    const currentIndex = tabs.findIndex((tab) => tab.id === tabId);
    if (currentIndex === -1) {
      return false;
    }

    const targetIndex = Math.max(0, Math.min(index, tabs.length - 1));
    if (targetIndex === currentIndex) {
      return false;
    }

    const [moved] = tabs.splice(currentIndex, 1);
    tabs.splice(targetIndex, 0, moved);

    this._tabs.clear();
    for (const tab of tabs) {
      this._tabs.set(tab.id, tab);
    }

    this.browser.eventsChannel.emit('tabcontainer:tabs-order-did-change', this);

    return true;
  }

  takeTab(tabId: TTabId): Tab | null {
    const tab = this._tabs.get(tabId);
    if (!tab) {
      return null;
    }

    this._tabs.delete(tabId);

    if (this._selectedTabId === tabId) {
      this._selectedTabId = null;
    }

    return tab;
  }

  insertTab(tab: Tab, index?: number): void {
    const tabs = this.tabs;
    const targetIndex =
      index === undefined ? tabs.length : Math.max(0, Math.min(index, tabs.length));

    tabs.splice(targetIndex, 0, tab);

    this._tabs.clear();
    for (const t of tabs) {
      this._tabs.set(t.id, t);
    }
  }

  get layout(): LayoutBase {
    return this._layout;
  }

  get visibleTabs(): Tab[] {
    return this.tabs.filter((t) => t.visible && !t.isClosed);
  }

  get activeTabsLength(): number {
    return this.tabs.filter((t) => !t.isClosed).length;
  }

  get isSplit(): boolean {
    return this.visibleTabs.length > 1;
  }

  get hasSplitTabs(): boolean {
    return this.activeTabsLength > 1;
  }

  setLayout(layout: LayoutBase) {
    if (this._layout.id === layout.id) {
      return;
    }
    this._layout = layout;
    this.browser.eventsChannel.emit('tabcontainer:layout-did-change', this);
  }

  rotateTabs(clockwise: boolean) {
    if (this.tabs.length <= 1) {
      return;
    }

    const tabsArray = this.tabs;
    const rotatedTabs = clockwise
      ? [tabsArray[tabsArray.length - 1], ...tabsArray.slice(0, tabsArray.length - 1)]
      : [...tabsArray.slice(1), tabsArray[0]];

    // Update the order of tabs in the container
    this._tabs.clear();
    for (const tab of rotatedTabs) {
      this._tabs.set(tab.id, tab);
    }

    this.browser.eventsChannel.emit('tabcontainer:tabs-rotated', this);
  }

  popTab(): Tab | null {
    const tabsArray = this.tabs;
    if (tabsArray.length === 0) {
      return null;
    }
    const poppedTab = tabsArray[tabsArray.length - 1];
    this._tabs.delete(poppedTab.id);
    if (this._selectedTabId === poppedTab.id) {
      this._selectedTabId = null;
    }
    return poppedTab;
  }

  get splitSizes(): ISplitSizes {
    return { ...this._splitSizes };
  }

  setSplitSize(divider: TSplitDividerId, size: number) {
    if (!Number.isFinite(size)) {
      return;
    }
    const next = Math.round(Math.min(SPLIT_MAX_SIZE, Math.max(SPLIT_MIN_SIZE, size)) * 10) / 10;
    if (this._splitSizes[divider] === next) {
      return;
    }
    this._splitSizes = { ...this._splitSizes, [divider]: next };
    this.browser.eventsChannel.emit('tabcontainer:split-size-did-change', this);
  }

  resetSplitSize(divider: TSplitDividerId) {
    this.setSplitSize(divider, SPLIT_DEFAULT_SIZE);
  }

  get firstSuspendedTab(): Tab | null {
    for (const tab of this.tabs) {
      if (tab.suspended) {
        return tab;
      }
    }
    return null;
  }

  get isClosed(): boolean {
    return this.tabs.length > 0 && this.tabs.every((tab) => tab.isClosed);
  }

  get ownAndChildTabs(): IConTab[] {
    const entries: IConTab[] = [];
    for (const tab of this.tabs) {
      entries.push({ tabContainer: this, tab });
    }
    for (const child of this.children) {
      entries.push(...child.ownAndChildTabs);
    }
    return entries;
  }

  get hasChildren(): boolean {
    return this.children.some((child) => !child.isClosed);
  }

  getVisibleTabPosition(tabId: TTabId): number {
    const tabsArray = this.visibleTabs;
    return tabsArray.findIndex((tab) => tab.id === tabId) + 1;
  }

  get children(): TabContainer[] {
    return Array.from(this._children.values());
  }

  removeChild(tabContainerId: TTabContainerId) {
    this._children.delete(tabContainerId);
  }

  moveChild(id: TTabContainerId, direction: 'up' | 'down'): boolean {
    const children = this.children;
    const index = children.findIndex((c) => c.id === id);
    if (index === -1) return false;

    const step = direction === 'up' ? -1 : 1;
    let newIndex = index + step;
    while (newIndex >= 0 && newIndex < children.length && children[newIndex].isClosed) {
      newIndex += step;
    }

    if (newIndex < 0 || newIndex >= children.length) return false;
    if (newIndex === index) return false;

    const [moved] = children.splice(index, 1);
    children.splice(newIndex, 0, moved);

    this._children.clear();
    for (const c of children) {
      this._children.set(c.id, c);
    }

    return true;
  }

  addChild(tabContainer: TabContainer) {
    this._children.set(tabContainer.id, tabContainer);
  }

  moveChildToIndex(id: TTabContainerId, index: number): boolean {
    const children = this.children;
    const currentIndex = children.findIndex((c) => c.id === id);
    if (currentIndex === -1) {
      return false;
    }

    const targetIndex = Math.max(0, Math.min(index, children.length - 1));
    if (targetIndex === currentIndex) {
      return false;
    }

    const [moved] = children.splice(currentIndex, 1);
    children.splice(targetIndex, 0, moved);

    this._children.clear();
    for (const c of children) {
      this._children.set(c.id, c);
    }

    return true;
  }

  createChildTabContainer(id: TTabContainerId, props?: ITabContainerProps): TabContainer {
    const tabContainer = new TabContainer(this.browser, id, props);
    tabContainer.setParent(this);
    this.addChild(tabContainer);
    return tabContainer;
  }

  setParent(tabContainer: TabContainer | null) {
    this._parent = tabContainer;
  }

  get parent(): TabContainer | null {
    return this._parent;
  }

  toggleChildrenCollapsed() {
    this._childrenCollapsed = !this._childrenCollapsed;
    this.browser.eventsChannel.emit('tabcontainer:children-collapsed-did-change', this);
  }

  get childrenCollapsed(): boolean {
    return this._childrenCollapsed;
  }
}
