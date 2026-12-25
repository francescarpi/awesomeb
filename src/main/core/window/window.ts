import { UIWindow, UITooltip, type IViewBoundsOptions, type IModalProps, type UIView } from '@/ui';
import type { IProps, ISelectTabProps } from './types';
import { Desktop, IDesktopProps, Browser, PromptsManager, Tab, TabContainer } from '@/core';
import { isRemoteDebuggingEnabled } from '@/core/automation';
import {
  MIN_DESKTOPS,
  MAX_DESKTOPS,
  LOCKED_DESKTOP_COMMANDS,
  LOCKED_DESKTOP_MODALS,
  SYSTEM_MODALS,
  TAB_REQUEST_MODALS,
} from './constants';
import {
  MAX_SPLIT_TABS,
  FLOATING_TAB_BORDER,
  FLOATING_TAB_DEFAULT_HEIGHT,
  FLOATING_TAB_DEFAULT_WIDTH,
  FLOATING_TAB_HEADER_HEIGHT,
  FLOATING_TAB_MIN_HEIGHT,
  FLOATING_TAB_MIN_WIDTH,
  LAYOUT_MARGIN,
} from '~/constants';
import type { Rectangle } from 'electron';
import { FloatingTabFrame, FLOATING_TAB_VIEW_ID } from './floating-tab';
import {
  IContextualModalParams,
  IDesCon,
  IDesConTab,
  TDesktopId,
  TPage,
  TTabId,
  TWindowId,
} from '~/types';
import log from 'electron-log';
import { registerWindowEvents } from './events';
import { SidebarPeek } from './sidebar-peek';

const scopeLog = log.scope('Window');

export class Window extends UIWindow {
  private readonly _desktops: Map<TDesktopId, Desktop> = new Map();
  private _selectedDesktopId: TDesktopId;
  private _previousDesktop: Desktop | null = null;
  private _unlockedDesktop: Desktop | null = null;
  private _desktopVisit = 0;
  private _whoInitiateRequireAttention: TTabId | null = null;
  private _floatingTabId: TTabId | null = null;
  private _floatingBounds: Rectangle | null = null;
  private _floatingCollapsed = false;
  private _fullScreenTabId: TTabId | null = null;
  private _floatingRaised = false;
  public readonly prompts = new PromptsManager(this);
  public readonly sidebarPeek = new SidebarPeek(this);

  constructor(
    public readonly browser: Browser,
    public readonly id: TWindowId,
    props?: IProps,
  ) {
    super(id, browser.eventsChannel, props?.bounds, {
      width: props?.sidebarWidth,
      collapsed: props?.sidebarCollapsed,
    });

    registerWindowEvents(this);

    this._selectedDesktopId = props?.selectedDesktopId || 1;

    this.renderViews();
  }

  get desktops(): Desktop[] {
    return Array.from(this._desktops.values());
  }

  getDesktop(id: TDesktopId): Desktop | null {
    return this._desktops.get(id) || null;
  }

  get selectedDesktop(): Desktop {
    return this._desktops.get(this._selectedDesktopId)!;
  }

  selectDesktop(target: 'next' | 'prev' | TDesktopId): Desktop | null {
    const deskIds = Array.from(this._desktops.keys()).sort((a, b) => a - b);
    const currentIndex = deskIds.indexOf(this._selectedDesktopId);

    let newIndex: number;

    if (target === 'next') {
      newIndex = (currentIndex + 1) % deskIds.length;
    } else if (target === 'prev') {
      newIndex = (currentIndex - 1 + deskIds.length) % deskIds.length;
    } else {
      newIndex = deskIds.indexOf(target);
      if (newIndex === -1) {
        scopeLog.warn(`Attempted to go to invalid desktop ID: ${target}`);
        return null;
      }
    }

    this._setSelectedDesktopId(deskIds[newIndex]);

    const selectedTab = this.selectedTab;
    if (selectedTab) {
      selectedTab.tab.updateLastAccessed();
    }

    this.browser.eventsChannel.emit(
      'window:selected-desktop-did-change',
      this,
      this.selectedDesktop,
    );

    return this.selectedDesktop;
  }

  private _setSelectedDesktopId(id: TDesktopId) {
    if (id === this._selectedDesktopId) {
      return;
    }

    const current = this._desktops.get(this._selectedDesktopId) ?? null;
    const relocked = this._unlockedDesktop;
    this._previousDesktop = current;
    this._unlockedDesktop = null;
    this._selectedDesktopId = id;
    this._desktopVisit++;

    if (relocked) {
      this.browser.eventsChannel.emit('window:desktop-did-relock', this, relocked);
    }
  }

  get desktopVisit(): number {
    return this._desktopVisit;
  }

  isDesktopLocked(desktop: Desktop): boolean {
    return desktop.isProtected && this._unlockedDesktop !== desktop;
  }

  get isSelectedDesktopLocked(): boolean {
    const desktop = this._desktops.get(this._selectedDesktopId);
    return desktop ? this.isDesktopLocked(desktop) : false;
  }

  unlockSelectedDesktop(password: string): boolean {
    const desktop = this.selectedDesktop;
    if (!this.isDesktopLocked(desktop) || !desktop.checkPassword(password)) {
      return false;
    }

    this._unlockedDesktop = desktop;
    this.browser.eventsChannel.emit('window:desktop-lock-did-change', this, desktop);
    return true;
  }

  setDesktopPassword(id: TDesktopId, password: string): boolean {
    const desktop = this.getDesktop(id);
    if (!desktop || desktop.isProtected) {
      return false;
    }

    const unlockedBefore = this._unlockedDesktop;
    if (desktop === this.selectedDesktop) {
      this._unlockedDesktop = desktop;
    }

    if (!desktop.setPassword(password)) {
      this._unlockedDesktop = unlockedBefore;
      return false;
    }

    return true;
  }

  removeDesktopPassword(id: TDesktopId, password: string): boolean {
    const desktop = this.getDesktop(id);
    if (!desktop || !desktop.removePassword(password)) {
      return false;
    }

    if (this._unlockedDesktop === desktop) {
      this._unlockedDesktop = null;
    }

    return true;
  }

  isCommandAllowed(trigger: string): boolean {
    return !this.isSelectedDesktopLocked || LOCKED_DESKTOP_COMMANDS.has(trigger);
  }

  canOpenModal(page: TPage): boolean {
    return !this.isSelectedDesktopLocked || LOCKED_DESKTOP_MODALS.has(page);
  }

  openModal(page: TPage, props?: IModalProps): boolean {
    if (!this.canOpenModal(page)) {
      scopeLog.info(`Modal ${page} blocked: desktop ${this.selectedDesktop.id} is locked`);
      return false;
    }

    this.modal.open(page, props);
    return true;
  }

  closeBlockedModal() {
    this.prompts.dismissFromLockedDesktops();

    const modal = this.modal.modal;
    if (!modal) {
      return;
    }

    if (TAB_REQUEST_MODALS.has(modal.page)) {
      const tabData = this.getTab(Number(modal.query.tabId));
      if (tabData && this.isDesktopLocked(tabData.desktop)) {
        tabData.tab.cancelPendingRequests();
        this.modal.close();
      }
      return;
    }

    if (!SYSTEM_MODALS.has(modal.page) && !this.canOpenModal(modal.page)) {
      this.modal.close();
    }
  }

  get fallbackDesktop(): Desktop | null {
    const current = this.selectedDesktop;
    const previous = this._previousDesktop;

    if (
      previous &&
      previous !== current &&
      this._desktops.get(previous.id) === previous &&
      !previous.isProtected
    ) {
      return previous;
    }

    return (
      this.desktops.sort((a, b) => a.id - b.id).find((d) => d !== current && !d.isProtected) ?? null
    );
  }

  leaveLockedDesktop(): Desktop | null {
    if (!this.isSelectedDesktopLocked) {
      return null;
    }

    const target = this.fallbackDesktop;
    if (!target) {
      return null;
    }

    return this.selectDesktop(target.id);
  }

  createDesktop(id: TDesktopId, props?: IDesktopProps): Desktop | null {
    if (this._desktops.size >= MAX_DESKTOPS) return null;
    const newDesktop = new Desktop(this.browser, this, id, props);
    this._desktops.set(id, newDesktop);
    this.browser.eventsChannel.emit('window:desktop-did-create', this, newDesktop);
    return newDesktop;
  }

  createDefaultDesktops() {
    for (let numDesktop = 0; numDesktop < MIN_DESKTOPS; numDesktop++) {
      this.createDesktop(numDesktop + 1);
    }
    scopeLog.info(`Created ${MIN_DESKTOPS} default desktops for window ${this.id}`);
  }

  closeDesktop(id: TDesktopId): boolean {
    if (this._desktops.size <= MIN_DESKTOPS) return false;

    const desktop = this._desktops.get(id);
    if (!desktop) return false;
    if (desktop.hasTabs) return false;

    let nextSelectedDesktop: Desktop | null = null;
    if (this._selectedDesktopId === id) {
      const ids = Array.from(this._desktops.keys()).sort((a, b) => a - b);
      const idx = ids.indexOf(id);
      const nextIdx = idx + 1 < ids.length ? idx + 1 : idx - 1;
      nextSelectedDesktop = this._desktops.get(ids[nextIdx])!;
    }

    this._desktops.delete(id);

    if (this._previousDesktop === desktop) {
      this._previousDesktop = null;
    }

    const allDesktops = Array.from(this._desktops.values()).sort((a, b) => a.id - b.id);
    this._desktops.clear();
    for (let i = 0; i < allDesktops.length; i++) {
      allDesktops[i].setId(i + 1);
      this._desktops.set(i + 1, allDesktops[i]);
    }

    if (nextSelectedDesktop) {
      this._previousDesktop = null;
      this._unlockedDesktop = null;
      this._selectedDesktopId = nextSelectedDesktop.id;
      this._desktopVisit++;
    }

    this.browser.eventsChannel.emit('window:desktop-did-remove', this);
    return true;
  }

  moveDesktop(id: TDesktopId, direction: 'left' | 'right') {
    const neighborId = direction === 'left' ? id - 1 : id + 1;
    this.swapDesktops(id, neighborId);
  }

  swapDesktops(id: TDesktopId, targetId: TDesktopId) {
    if (id === targetId) return;

    const desktop = this._desktops.get(id);
    const target = this._desktops.get(targetId);

    if (!desktop || !target) return;

    desktop.setId(targetId);
    target.setId(id);

    // Rebuild map sorted by ID to preserve iteration order
    const allDesktops = Array.from(this._desktops.values());
    allDesktops.sort((a, b) => a.id - b.id);
    this._desktops.clear();
    for (const d of allDesktops) {
      this._desktops.set(d.id, d);
    }

    if (this._selectedDesktopId === id) {
      this._selectedDesktopId = targetId;
    } else if (this._selectedDesktopId === targetId) {
      this._selectedDesktopId = id;
    }

    this.browser.eventsChannel.emit('window:desktops-order-did-change', this);
  }

  getTab(id: TTabId): IDesConTab | null {
    const tab = this.browser.getTab(id);
    if (!tab || tab.window.id !== this.id) {
      return null;
    }

    return {
      desktop: tab.desktop,
      tabContainer: tab.tabContainer,
      tab: tab.tab,
    };
  }

  getNextOrPreviousTabOfActiveDesktop(
    direction: 'next' | 'prev',
    opts?: ISelectTabProps,
  ): IDesConTab | null {
    const desktop = this.selectedDesktop;
    const tabContainer = desktop.selectedTabContainer;
    const sameDesktop = opts?.sameDesktop ?? false;
    const sequence = this._buildTabSequence(sameDesktop ? [desktop] : this.desktops);

    if (sequence.length === 0) {
      return null;
    }

    if (!tabContainer) {
      return sequence[direction === 'next' ? 0 : sequence.length - 1];
    }

    const selectedTab = tabContainer.selectedTab;
    const currentIndex = selectedTab
      ? sequence.findIndex(
          (c) => c.tab.id === selectedTab.id && c.tabContainer.id === tabContainer.id,
        )
      : -1;

    if (currentIndex === -1) {
      return sequence[direction === 'next' ? 0 : sequence.length - 1];
    }

    const newIndex =
      direction === 'next'
        ? (currentIndex + 1) % sequence.length
        : (currentIndex - 1 + sequence.length) % sequence.length;

    return sequence[newIndex] ?? null;
  }

  private _buildTabSequence(desktops: Desktop[]): IDesConTab[] {
    const result: IDesConTab[] = [];
    const walk = (desktop: Desktop, tc: TabContainer) => {
      for (const tab of tc.tabs) {
        if (tab.isClosed) continue;
        result.push({ desktop, tabContainer: tc, tab });
      }
      for (const child of tc.children) {
        walk(desktop, child);
      }
    };
    for (const desktop of desktops) {
      if (this.isDesktopLocked(desktop)) {
        continue;
      }
      for (const tc of desktop.tabContainers) {
        walk(desktop, tc);
      }
    }
    return result;
  }

  openClosedTab(tabId: TTabId) {
    const tabData = this.getTab(tabId);
    if (!tabData) {
      scopeLog.warn(`No tab found with id: ${tabId}`);
      return;
    }

    if (tabData.tabContainer.activeTabsLength >= MAX_SPLIT_TABS) {
      scopeLog.warn(
        `Cannot reopen tab ${tabId}: its container ${tabData.tabContainer.id} already has ` +
          `${tabData.tabContainer.activeTabsLength} active tabs (max ${MAX_SPLIT_TABS}).`,
      );
      return;
    }

    tabData.tab.resume();

    this.hideTooltip();
    this.addView(tabData.tab);

    this.selectTab(tabData.tab.id);

    this.browser.eventsChannel.emit('window:tab-did-resume', this, tabData);
  }

  async selectTab(target: 'next' | 'prev' | TTabId, opts?: ISelectTabProps) {
    this.renderViews();

    if (target === 'next' || target === 'prev') {
      const conTab = this.getNextOrPreviousTabOfActiveDesktop(target, opts);
      if (conTab) {
        await this.selectTab(conTab.tab.id);
      }
      return;
    }

    const result = this.getTab(target);
    if (!result) {
      return;
    }

    const { desktop, tabContainer, tab } = result;

    this._setSelectedDesktopId(desktop.id);

    tabContainer.selectTab(tab.id);
    desktop.selectTabContainer(tabContainer.id);

    tab.updateLastAccessed();
    tab.setRequireAttention(false);

    if (tab.suspended) {
      tab.resume();

      this.hideTooltip();
      this.addView(tab);
      this.renderViews();
      this.browser.eventsChannel.emit('window:selected-tab-did-change', this, result);
      this.browser.eventsChannel.emit('window:tab-did-resume', this, result);

      return;
    }

    this.renderViews();

    this.browser.eventsChannel.emit('window:selected-tab-did-change', this, result);
  }

  get tabs(): IDesConTab[] {
    const allTabs: IDesConTab[] = [];
    for (const desktop of this._desktops.values()) {
      for (const tc of desktop.tabContainers) {
        for (const entry of tc.ownAndChildTabs) {
          allTabs.push({ desktop, ...entry });
        }
      }
    }
    return allTabs;
  }

  get hasTabsVisible(): boolean {
    const desktop = this.selectedDesktop;
    return (
      desktop &&
      desktop.selectedTabContainer !== null &&
      desktop.selectedTabContainer.selectedTab !== null
    );
  }

  get tabContainers(): IDesCon[] {
    const allContainers: IDesCon[] = [];
    for (const desktop of this._desktops.values()) {
      for (const tabContainer of desktop.tabContainers) {
        allContainers.push({ desktop, tabContainer });
      }
    }
    return allContainers;
  }

  removeAllTabViews(tabId: TTabId) {
    for (const view of this.views) {
      if (view.viewId.startsWith(`tab-${tabId}#`)) {
        this.removeView(view.viewId);
      }
    }
  }

  async suspendTab(id: TTabId, props?: { emit?: boolean }): Promise<boolean> {
    const result = this.getTab(id);
    if (!result) {
      return false;
    }

    const { tabContainer, desktop, tab } = result;

    if (tab.tabPreview) {
      this.browser.closeTabPreview(tab.id);
    }

    this.clearFloatingTab(tab.id);

    tab.saveHistory();
    tab.suspend();

    if (tabContainer.selectedTab?.id === tab.id) {
      tabContainer.selectTab(null);
    }

    if (desktop.selectedTabContainer?.id === tabContainer.id) {
      desktop.selectTabContainer(null);
    }

    tab.setVisible(false);
    tab.stopFindInPage();

    // With remote debugging enabled, keep the tab's view attached to the window
    // (hidden, but not removed). A detached WebContentsView is not exposed as a
    // controllable DevTools target, so the tab would be invisible to an AI agent
    // even though its WebContents is still alive.
    if (!isRemoteDebuggingEnabled()) {
      this.removeAllTabViews(tab.id);
    }

    this.renderViews();

    this.browser.mediaManager.removeSession(id);

    scopeLog.debug(
      `Suspended tab ${id}. Total views in window: ${this.bw.contentView.children.length}`,
    );

    if (props?.emit ?? true) {
      this.browser.eventsChannel.emit('window:tab-did-suspend', this);
    }

    return true;
  }

  getLastAccessedTab(props?: { desktop?: Desktop; ignore?: TTabId[] }): IDesConTab | null {
    const desktop = props?.desktop || null;
    const ignore = props?.ignore ? new Set(props.ignore) : null;

    const candidates = this.tabs.filter((conTab) => {
      if (conTab.tab.suspended || conTab.tab.isClosed) {
        return false;
      }
      if (desktop && conTab.desktop.id !== desktop.id) {
        return false;
      }
      if (ignore && ignore.has(conTab.tab.id)) {
        return false;
      }
      return true;
    });

    if (candidates.length === 0) {
      return null;
    }

    let best = candidates[0];
    for (let i = 1; i < candidates.length; i++) {
      if (candidates[i].tab.lastAccessed > best.tab.lastAccessed) {
        best = candidates[i];
      }
    }

    return best;
  }

  renderViews(options?: IViewBoundsOptions) {
    for (const view of this.views) {
      view.checkVisibility(this);
    }

    this._syncFloatingTabOrder();
    this.sidebarPeek.sync();
    this.floatingTabContentShown?.tab.setRequireAttention(false);

    // Tabs are refreshed first: the views attached to a tab (find-in-page bar,
    // fail-load and certificate-error overlays, tab preview) are positioned
    // relative to the tab, and they read its TARGET bounds. If a tab were
    // refreshed after them, they would use the previous layout.
    for (const view of this.views) {
      if (!view.visible) {
        continue;
      }
      if (view instanceof Tab) {
        view.refreshBounds(this, options);
      }
    }

    for (const view of this.views) {
      if (!view.visible && !['tab-switcher', 'tab-marks', 'urlbar'].includes(view.viewId)) {
        continue;
      }
      if (view instanceof Tab) {
        continue;
      }
      view.refreshBounds(this, options);
    }
  }

  sendMessage(channel: string, ...args: unknown[]) {
    super.sendMessage(channel, ...args);
    this.sidebarPeek.send(channel, ...args);
  }

  openEmojiPicker(tabId: TTabId) {
    const target = this.sidebarPeek.isOpen ? this.sidebarPeek : this.webContents;
    target.send('tabs:open-emoji-picker', tabId);
  }

  toggleSidebar(window: Window) {
    this.sidebarPeek.handOver();
    super.toggleSidebar(window);
    this.hideTooltip();
  }

  toggleMaximizeArea(window: Window) {
    super.toggleMaximizeArea(window);
    this.hideTooltip();
  }

  showTabSwitcher() {
    super.showTabSwitcher();
    // Refresh on the hidden→visible transition: the switcher view is created
    // hidden and both callers (menu accelerator, Ctrl+Tab keydown) already
    // guard on !isTabSwitcherVisible, so this fires exactly once per open.
    this.browser.toRenderer.refreshTabSwitcher(this);
  }

  get tabsRequireAttention(): IDesConTab[] {
    const tabs = this.tabs.filter(
      (conTab) => conTab.tab.requireAttention && !this.isDesktopLocked(conTab.desktop),
    );
    return tabs;
  }

  setFullScreen(fullScreen: boolean) {
    super.setFullScreen(fullScreen);
    if (!fullScreen) {
      this._fullScreenTabId = null;
    }
    this.renderViews();
  }

  get selectedTab(): IDesConTab | null {
    const desktop = this.selectedDesktop;
    const tabContainer = desktop.selectedTabContainer;
    const selectedTab = tabContainer?.selectedTab;

    if (desktop && tabContainer && selectedTab) {
      return { desktop, tabContainer, tab: selectedTab };
    }

    return null;
  }

  get visibleSelectedTab(): IDesConTab | null {
    return this.isSelectedDesktopLocked ? null : this.selectedTab;
  }

  showTooltip(tooltip: string, x: number, y: number) {
    this.hideTooltip();

    const view = new UITooltip(this.id, tooltip, x, y);
    this.addView(view);
  }

  hideTooltip() {
    const view = this.getView<UITooltip>('tooltip');
    if (view) {
      this.removeView('tooltip');
    }
  }

  openContextualModal(page: TPage, params: IContextualModalParams) {
    this.modal.openContextual(page, params);
    this.renderViews();
    this.browser.eventsChannel.emit('window:contextual-menu-opened', this);
  }

  closeContextualModal() {
    this.modal.closeContextual();
    this.renderViews();
    this.browser.eventsChannel.emit('window:contextual-menu-closed', this);
  }

  get floatingTab(): IDesConTab | null {
    if (this._floatingTabId === null) {
      return null;
    }
    return this.getTab(this._floatingTabId);
  }

  isFloatingTab(id: TTabId): boolean {
    return this._floatingTabId === id;
  }

  get floatingTabShown(): IDesConTab | null {
    const data = this.floatingTab;
    if (!data || (this.fullScreen && this._fullScreenTabId !== data.tab.id)) {
      return null;
    }

    const { desktop, tab } = data;
    if (
      tab.suspended ||
      tab.isClosed ||
      desktop === this.selectedDesktop ||
      this.isDesktopLocked(desktop) ||
      this.isSelectedDesktopLocked
    ) {
      return null;
    }

    return data;
  }

  setFloatingTab(id: TTabId | null): boolean {
    if (id !== null) {
      const data = this.getTab(id);
      if (!data || data.tab.isClosed || data.tab.suspended) {
        return false;
      }
    }

    if (this._floatingTabId === id) {
      return true;
    }

    this._lowerFloatingTab();
    this._floatingTabId = id;
    this._floatingCollapsed = false;

    if (id === null) {
      if (this.hasView(FLOATING_TAB_VIEW_ID)) {
        this.removeView(FLOATING_TAB_VIEW_ID);
      }
    } else if (!this.hasView(FLOATING_TAB_VIEW_ID)) {
      this.addView(new FloatingTabFrame(this.id));
    }

    this.browser.eventsChannel.emit('window:floating-tab-did-change', this);
    return true;
  }

  clearFloatingTab(id: TTabId) {
    if (this._floatingTabId === id) {
      this.setFloatingTab(null);
    }
  }

  pruneFloatingTab(): boolean {
    if (this._floatingTabId === null || this.floatingTab) {
      return false;
    }
    return this.setFloatingTab(null);
  }

  get floatingTabContentShown(): IDesConTab | null {
    if (this._floatingCollapsed && !this.floatingFullScreen) {
      return null;
    }
    return this.floatingTabShown;
  }

  get floatingFrameShown(): boolean {
    return this.floatingTabShown !== null && !this.fullScreen;
  }

  get floatingFullScreen(): boolean {
    return this.fullScreen && this.floatingTabShown !== null;
  }

  get focusedFloatingTab(): IDesConTab | null {
    const data = this.floatingTabContentShown;
    if (!data) {
      return null;
    }

    const focused = this.views.some(
      (view) =>
        view.viewId.startsWith(data.tab.viewId) &&
        !view.isDestroyed &&
        view.webContents.isFocused(),
    );
    return focused ? data : null;
  }

  setFullScreenTab(id: TTabId | null) {
    if (this._fullScreenTabId === id) {
      return;
    }
    this._fullScreenTabId = id;
    if (this.fullScreen) {
      this.renderViews();
    }
  }

  isTabOverlayVisible(tab: Tab): boolean {
    if (this.floatingFullScreen) {
      return this.floatingTabContentShown?.tab === tab;
    }
    return this.visibleSelectedTab?.tab === tab || this.floatingTabContentShown?.tab === tab;
  }

  get floatingCollapsed(): boolean {
    return this._floatingCollapsed;
  }

  toggleFloatingTabCollapsed() {
    if (this._floatingTabId === null) {
      return;
    }
    this._floatingCollapsed = !this._floatingCollapsed;
    this.renderViews();
    this.browser.toRenderer.refreshFloatingTab(this);
  }

  private get _requestedFloatingBounds(): Rectangle {
    const area = this.tabsArea;
    return (
      this._floatingBounds ?? {
        x: area.x + area.width - FLOATING_TAB_DEFAULT_WIDTH - LAYOUT_MARGIN * 2,
        y: area.y + area.height - FLOATING_TAB_DEFAULT_HEIGHT - LAYOUT_MARGIN * 2,
        width: FLOATING_TAB_DEFAULT_WIDTH,
        height: FLOATING_TAB_DEFAULT_HEIGHT,
      }
    );
  }

  private _clampFloatingBounds(requested: Rectangle, minHeight: number): Rectangle {
    const { width: winWidth, height: winHeight } = this.bounds;

    const clamp = (value: number, min: number, max: number) =>
      Math.round(Math.min(Math.max(value, min), Math.max(min, max)));

    const width = clamp(requested.width, FLOATING_TAB_MIN_WIDTH, winWidth);
    const height = clamp(requested.height, minHeight, winHeight);

    return {
      x: clamp(requested.x, 0, winWidth - width),
      y: clamp(requested.y, 0, winHeight - height),
      width,
      height,
    };
  }

  get floatingBounds(): Rectangle {
    return this._clampFloatingBounds(this._requestedFloatingBounds, FLOATING_TAB_MIN_HEIGHT);
  }

  get floatingFrameBounds(): Rectangle {
    if (!this._floatingCollapsed) {
      return this.floatingBounds;
    }

    return this._clampFloatingBounds(
      { ...this._requestedFloatingBounds, height: FLOATING_TAB_HEADER_HEIGHT },
      FLOATING_TAB_HEADER_HEIGHT,
    );
  }

  get floatingContentBounds(): Rectangle {
    const { x, y, width, height } = this.floatingBounds;
    return {
      x: x + FLOATING_TAB_BORDER,
      y: y + FLOATING_TAB_HEADER_HEIGHT,
      width: width - FLOATING_TAB_BORDER * 2,
      height: height - FLOATING_TAB_HEADER_HEIGHT - FLOATING_TAB_BORDER,
    };
  }

  setFloatingBounds(bounds: Rectangle): Rectangle {
    if ([bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) {
      if (this._floatingCollapsed) {
        const height = this.floatingBounds.height;
        this._floatingBounds = { ...bounds, height: FLOATING_TAB_HEADER_HEIGHT };
        this._floatingBounds = { ...this.floatingFrameBounds, height };
      } else {
        this._floatingBounds = { ...bounds };
        this._floatingBounds = this.floatingBounds;
      }
    }

    const shown = this.floatingTabShown;
    if (shown) {
      this.getView<FloatingTabFrame>(FLOATING_TAB_VIEW_ID)?.refreshBounds(this);
      const content = this.floatingTabContentShown?.tab;
      if (content) {
        content.refreshBounds(this);
        for (const view of this.views) {
          if (view !== content && view.visible && view.viewId.startsWith(content.viewId)) {
            view.refreshBounds(this);
          }
        }
      }
    }

    return this.floatingFrameBounds;
  }

  private _syncFloatingTabOrder() {
    const shown = this.floatingTabShown;

    if (shown && (!this._floatingRaised || this._isFloatingTabCovered(shown.tab))) {
      this._placeFloatingTab(shown.tab);
      this._floatingRaised = true;
      return;
    }

    if (!shown && !(this.fullScreen && this._fullScreenTabId === null)) {
      this._lowerFloatingTab();
    }
  }

  private _focusedFloatingView(floating: Tab): UIView | null {
    return (
      this.views.find(
        (view) =>
          view.viewId.startsWith(floating.viewId) &&
          !view.isDestroyed &&
          view.webContents.isFocused(),
      ) ?? null
    );
  }

  private _isTabLayerView(view: UIView, floating: Tab): boolean {
    return (
      /^tab-\d+#/.test(view.viewId) && !view.viewId.startsWith(floating.viewId) && view.visible
    );
  }

  private _placeFloatingTab(floating: Tab) {
    const focused = this._focusedFloatingView(floating);
    let anchor: UIView | null = null;
    let anchorIndex = -1;
    for (const view of this.views) {
      if (!this._isTabLayerView(view, floating)) {
        continue;
      }
      const index = this.viewIndex(view.viewId);
      if (index > anchorIndex) {
        anchor = view;
        anchorIndex = index;
      }
    }

    if (anchor) {
      this.moveViewAbove(FLOATING_TAB_VIEW_ID, anchor.viewId);
    } else {
      this.moveViewToBottom(FLOATING_TAB_VIEW_ID);
    }
    this.moveViewAbove(floating.viewId, FLOATING_TAB_VIEW_ID);

    let previous = floating.viewId;
    for (const view of this.views) {
      if (view !== floating && view.viewId.startsWith(floating.viewId)) {
        this.moveViewAbove(view.viewId, previous);
        previous = view.viewId;
      }
    }

    focused?.webContents.focus();
  }

  private _isFloatingTabCovered(floating: Tab): boolean {
    const frameIndex = this.viewIndex(FLOATING_TAB_VIEW_ID);
    if (frameIndex === -1) {
      return false;
    }

    return this.views.some(
      (view) => this._isTabLayerView(view, floating) && this.viewIndex(view.viewId) > frameIndex,
    );
  }

  private _lowerFloatingTab() {
    if (!this._floatingRaised) {
      return;
    }

    this._floatingRaised = false;

    const data = this.floatingTab;
    if (data) {
      const focused = this._focusedFloatingView(data.tab);
      this.moveViewToBottom(data.tab.viewId);
      focused?.webContents.focus();
    }
  }

  get whoInitiateRequireAttention(): TTabId | null {
    return this._whoInitiateRequireAttention;
  }

  setWhoInitiateRequireAttention(id: TTabId | null) {
    this._whoInitiateRequireAttention = id;
  }
}
