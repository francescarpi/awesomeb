import {
  getCommand,
  TCommandTrigger,
  config,
  Window,
  Session,
  IWindowProps,
  getTheme,
  Downloads,
  Extensions,
  partitions,
  WelcomeWindow,
  TabPreview,
  history,
  MediaManager,
  AppUpdater,
  Bookmarks,
  Favicons,
  tabTags,
  safeBrowsing,
} from '@/core';
import { Desktop } from '@/core/desktop/desktop';
import { TabContainer } from '@/core/tab/tab-container';
import { Tab } from '@/core/tab/tab';
import { isInternalUrl } from '@/core/tab/helpers';
import {
  IWinDes,
  IWinDesCon,
  IWinDesConTab,
  TPartitionId,
  TTabContainerId,
  TTabId,
  TWindowId,
} from '~/types';
import {
  mainMenuTemplate,
  sameMenuTemplate,
  minimumMenu,
  bookmarkSubMenu,
  recentHistoryItems,
} from '@/menu';
import { Menu, BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import type { IInstalledMenu } from './types';
import EventEmitter from 'events';
import { registerBrowserEvents } from './events';
import { registerVisitHistoryHooks } from '@/core/visit-history';
import log from 'electron-log';
import { BrowserRenderer } from './renderer.from';
import { BrowserToRenderer } from './renderer.to';
import { IMoveTabProps, IOpenUrlProps } from './types';
import { parseQuery, parseTarget } from './helpers';
import { IdGenerator } from './idgenerator';
import type { ISessionTab, ISessionTabContainer } from '@/core/session/schemes';
import { INTERNAL_PROTOCOL } from '~/constants';
import { moveAsChild, moveToTarget, removeFromParent } from './helpers.move';
import { moveTabToPosition, type TabMovePosition } from './helpers.move.position';

const scopeLog = log.scope('Browser');

export class Browser {
  private readonly _windows: Map<TWindowId, Window> = new Map();
  private _activeWindowId: TWindowId | null = null;
  private readonly _tabIndex: Map<TTabId, IWinDesConTab> = new Map();
  private readonly _webContentsIndex: Map<number, TTabId> = new Map();
  private readonly _tabContainerIndex: Map<TTabContainerId, IWinDesCon> = new Map();
  private _welcomeWindow: WelcomeWindow | null = null;
  private _lastActiveWindowId: TWindowId | null = null;
  private _menuRefreshScheduled = false;
  private _installedMenu: IInstalledMenu | null = null;
  private _closedTabsTrim: Promise<void> | null = null;
  private _bookmarksMenuCache: MenuItemConstructorOptions[] | null = null;
  private _historyMenuCache: MenuItemConstructorOptions[] | null = null;

  public readonly eventsChannel = new EventEmitter();
  public readonly renderer = new BrowserRenderer(this);
  public readonly toRenderer = new BrowserToRenderer(this);
  public readonly idGenerator = new IdGenerator(this);
  public readonly downloads = new Downloads(this);
  public readonly extensions = new Extensions(this);
  public readonly mediaManager = new MediaManager(this);
  public readonly appUpdater = new AppUpdater(this);
  public readonly bookmarks = new Bookmarks(this);
  public readonly favicons = new Favicons({
    onByUrlChange: () => {
      this.invalidateBookmarksMenuCache();
      this.invalidateHistoryMenuCache();
      this.toRenderer.refreshBookmarksBar();
    },
  });
  public readonly tabTags = tabTags;

  constructor() {
    registerBrowserEvents(this);
    registerVisitHistoryHooks(this);
  }

  async loadSession() {
    const session = new Session(this);

    if (session.windows.length === 0) {
      const newWindow = this.createWindow(1);
      newWindow.createDefaultDesktops();
      await this.refreshMainMenu();
      this.scheduleFaviconsCleanup();
      return;
    }

    for (const winStore of session.windows) {
      const newWindow = this.createWindow(winStore.id, {
        bounds: winStore.bounds,
        sidebarWidth: winStore.sidebarWidth,
        sidebarCollapsed: winStore.sidebarCollapsed && !winStore.areaMaximized,
      });

      for (const deskStore of winStore.desktops) {
        const theme = getTheme(deskStore.theme);
        const { shortName, longName, protection } = deskStore;

        const desktop = newWindow.createDesktop(deskStore.id, {
          theme,
          shortName,
          longName,
          protection,
        });
        if (!desktop) continue;

        for (const tabConStore of deskStore.tabContainers) {
          this._loadTabContainer(newWindow, desktop, null, tabConStore);
        }
      }

      newWindow.selectDesktop(winStore.selectedDesktopId);
    }

    this.trimClosedTabs();

    await this.refreshMainMenu();
    this.scheduleFaviconsCleanup();
  }

  private scheduleFaviconsCleanup() {
    setImmediate(() => {
      try {
        const keepUrls = [
          ...this.bookmarks.plainList.map((bookmark) => bookmark.url),
          ...this.tabs.flatMap(({ tab }) => (!tab.isClosed && tab.url ? [tab.url] : [])),
        ];
        const keepTabIds = this.tabs.map(({ tab }) => tab.id);
        this.favicons
          .cleanExpiredFavicons({ keepUrls, keepTabIds })
          .catch((err) => scopeLog.error('cleanExpiredFavicons failed:', err));
      } catch (err) {
        scopeLog.error('cleanExpiredFavicons failed:', err);
      }
    });
  }

  createWindow(id: TWindowId, props?: IWindowProps): Window {
    const w = new Window(this, id, props);
    this._windows.set(w.id, w);

    scopeLog.info(
      `Created window with id ${w.id} ` +
        `(Total windows: ${BrowserWindow.getAllWindows().length})`,
    );

    this.setActiveWindowId(w.id);

    if (props?.withDesktops) {
      w.createDefaultDesktops();
    }

    return w;
  }

  removeWindow(id: TWindowId) {
    const w = this._windows.get(id);
    if (!w) {
      scopeLog.warn(`No window found with id ${id}`);
      return;
    }

    for (const desktop of w.desktops) {
      for (const tabContainer of desktop.tabContainers) {
        this._tabContainerIndex.delete(tabContainer.id);
        for (const tab of tabContainer.tabs) {
          this.unindexTab(tab.id);
        }
      }
    }

    this._windows.delete(id);

    scopeLog.info(
      `Removed window with id ${id} ` + `(Total windows: ${BrowserWindow.getAllWindows().length})`,
    );

    if (this._activeWindowId === id) {
      this._activeWindowId = null;
    }
  }

  get windows(): Window[] {
    return Array.from(this._windows.values());
  }

  getWindow(id: TWindowId): Window | null {
    return this._windows.get(id) || null;
  }

  async refreshMainMenu(): Promise<void> {
    if (this._menuRefreshScheduled) return;
    this._menuRefreshScheduled = true;

    await new Promise<void>((resolve) => {
      setTimeout(async () => {
        try {
          await this._installMainMenu();
        } catch (err) {
          scopeLog.error('refreshMainMenu failed:', err);
        } finally {
          this._menuRefreshScheduled = false;
          resolve();
        }
      }, 0);
    });
  }

  private async _installMainMenu(): Promise<void> {
    const window = this.activeWindow;
    const tab = window?.selectedTab?.tab ?? null;
    const template = await mainMenuTemplate(this, false);

    const installed = this._installedMenu;
    if (
      installed?.window === window &&
      installed.tab === tab &&
      sameMenuTemplate(installed.template, template)
    ) {
      return;
    }

    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
    this._installedMenu = { window, tab, template };
  }

  toggleBookmarksBar(): void {
    config.save({
      ...config.config,
      bookmarksBarVisible: !config.getProperty('bookmarksBarVisible'),
    });

    this.toRenderer.refreshBookmarksBar();
    for (const window of this.windows) {
      this.eventsChannel.emit('window:layout-did-change', window, {
        animate: !window.reducedMotion,
      });
    }
    this.refreshMainMenu();
  }

  invalidateBookmarksMenuCache(): void {
    this._bookmarksMenuCache = null;
  }

  async getBookmarksSubMenu(window: Window | null): Promise<MenuItemConstructorOptions[]> {
    // Cache is keyed on nullness instead of the window id: the submenu content
    // is window-agnostic, so focus/blur cycles no longer rebuild favicons.
    // Invalidation clears the cache, so a non-null cache is always valid.
    if (this._bookmarksMenuCache !== null) {
      return this._bookmarksMenuCache;
    }
    const items = await bookmarkSubMenu(this, window, this.bookmarks.all);
    this._bookmarksMenuCache = items;
    return items;
  }

  invalidateHistoryMenuCache(): void {
    this._historyMenuCache = null;
  }

  getHistoryMenuItems(): MenuItemConstructorOptions[] {
    if (this._historyMenuCache !== null) {
      return this._historyMenuCache;
    }
    const items = recentHistoryItems(this);
    this._historyMenuCache = items;
    return items;
  }

  setActiveWindowId(id: TWindowId | null) {
    if (id !== null) {
      this._lastActiveWindowId = id;
    }
    this._activeWindowId = id;
  }

  get activeWindow(): Window | null {
    if (this._activeWindowId === null) {
      return null;
    }
    return this.getWindow(this._activeWindowId);
  }

  get lastActiveWindow(): Window | null {
    const last =
      this._lastActiveWindowId === null ? null : this.getWindow(this._lastActiveWindowId);
    return this.activeWindow ?? last ?? this.windows.at(-1) ?? null;
  }

  async performCommand(
    window: Window,
    trigger: TCommandTrigger,
    params?: Record<string, unknown>,
  ): Promise<unknown> {
    const command = getCommand(trigger);
    if (!command) {
      scopeLog.error(`Command not found for trigger: ${trigger}`);
      return;
    }

    if (!window.isCommandAllowed(trigger)) {
      scopeLog.info(`Command ${trigger} blocked: desktop ${window.selectedDesktop.id} is locked`);
      return;
    }

    const floating = window.focusedFloatingTab;
    const desktop = floating?.desktop ?? window.selectedDesktop;
    const tabContainer = floating?.tabContainer ?? desktop?.selectedTabContainer ?? null;
    const tab = floating?.tab ?? tabContainer?.selectedTab ?? null;

    const result = await command.handler({
      browser: this,
      window,
      desktop,
      tabContainer,
      tab,
      params,
    });

    if (command.onPerformed) {
      command.onPerformed(result);
    }

    await this.refreshMainMenu();

    return result;
  }

  async duplicateTab(tabId: TTabId, props?: IOpenUrlProps): Promise<IWinDesConTab | null> {
    const tabResult = this.getTab(tabId);
    if (!tabResult) {
      scopeLog.error(`Tab with id ${tabId} not found for duplication`);
      return null;
    }

    if (!tabResult.tab.url) {
      scopeLog.warn(`Tab with id ${tabId} has no URL to duplicate`);
      return null;
    }

    return this.openURL(tabResult.tab.url, {
      ...props,
      activeTabContainerId: tabResult.tabContainer.id,
    });
  }

  async replaceTab(
    tabId: TTabId,
    partitionId: TPartitionId,
    options?: { allowEmpty?: boolean },
  ): Promise<IWinDesConTab | null> {
    if (partitionId === partitions.internal.id) {
      return null;
    }

    const result = this.getTab(tabId);
    if (!result) {
      return null;
    }

    const { tab: oldTab, tabContainer, window, desktop } = result;
    const url = oldTab.url;
    if ((!url && !options?.allowEmpty) || tabContainer.getTab(oldTab.id) !== oldTab) {
      return null;
    }
    const partition = url?.startsWith(`${INTERNAL_PROTOCOL}://`)
      ? partitions.internal
      : partitions.get(partitionId) || partitions.default;
    const wasSelected = tabContainer.selectedTab?.id === oldTab.id;
    const wasActiveContainer = desktop.selectedTabContainer === tabContainer;
    const keepSuspended = oldTab.isClosed || (!!url && oldTab.suspended);
    const replacement = new Tab(this, this.idGenerator.nextTabId, {
      partition,
      suspended: keepSuspended,
      url,
      title: keepSuspended ? oldTab.pageTitle : undefined,
      favicon: keepSuspended ? oldTab.favicon : undefined,
      customTitle: oldTab.customTitle,
      openTabsAsChild: oldTab.openTabsAsChild,
      emoji: oldTab.emoji,
      pinnedUrl: oldTab.pinnedUrl,
      closedAt: oldTab.closedAt,
      lastAccessed: oldTab.lastAccessed,
    });

    if (!tabContainer.replaceTab(oldTab.id, replacement)) {
      replacement.closeWebContents();
      return null;
    }

    if (oldTab.tabPreview) {
      this.closeTabPreview(oldTab.id);
    }

    const wasFloating = window.isFloatingTab(oldTab.id);
    window.clearFloatingTab(oldTab.id);

    this._disposeTabResources(oldTab, window, true);
    history.delete(oldTab.id);

    this.indexTab(window, desktop, tabContainer, replacement);
    if (!keepSuspended) {
      window.addView(replacement);
    }
    if (wasFloating) {
      window.setFloatingTab(replacement.id);
    }
    window.renderViews();

    if (wasSelected) {
      tabContainer.selectTab(replacement.id);
    }
    if (wasActiveContainer) {
      desktop.selectTabContainer(tabContainer.id);
    }

    this.eventsChannel.emit('browser:tab-did-replace', window, {
      desktop,
      tabContainer,
      tab: replacement,
    });

    if (url && !keepSuspended) {
      replacement.loadURL(url);
    }

    return { window, desktop, tabContainer, tab: replacement };
  }

  async openURL(query: string, props?: IOpenUrlProps): Promise<IWinDesConTab | null> {
    scopeLog.info(`Opening URL with query: ${query}`);

    const url = parseQuery(query, props?.searchEngineCode);
    if (!url) {
      scopeLog.error(`Invalid URL or query provided: ${query}`);
      return null;
    }

    const selectedTab = this.selectedTab;
    if (
      selectedTab &&
      props?.targetId === 'current-tab' &&
      this.isTabAccessible(selectedTab) &&
      (!selectedTab.tab.isInternal || isInternalUrl(url))
    ) {
      selectedTab.tab.loadURL(url);
      return selectedTab;
    }

    const result = parseTarget(this, {
      targetId: props?.targetId,
      partitionId: props?.partitionId,
      parentTabContainer: props?.parentTabContainer,
      activeTabContainerId: props?.activeTabContainerId,
      window: props?.window,
    });

    if (!result) {
      scopeLog.error('Invalid target for opening URL');
      return null;
    }

    const { window, desktop, tabContainer, partition } = result;

    this.indexTabContainer(window, desktop, tabContainer);

    const intPartition = url.startsWith(`${INTERNAL_PROTOCOL}://`) ? partitions.internal : null;

    const tab = tabContainer.createTab(this.idGenerator.nextTabId, {
      partition: intPartition || partition,
      suspended: false,
      url,
    });

    this.indexTab(window, desktop, tabContainer, tab);

    if (props?.selectTab) {
      tabContainer.selectTab(tab.id);
      desktop.selectTabContainer(tabContainer.id);
      window.selectDesktop(desktop.id);
    }

    window.addView(tab);
    window.renderViews();

    this.eventsChannel.emit('browser:url-opened', window);

    tab.loadURL(url);

    return { window, desktop, tabContainer, tab };
  }

  async moveTab(tabId: TTabId, targetId: string, props?: IMoveTabProps) {
    const sourceData = this.getTab(tabId);
    if (!sourceData) {
      scopeLog.error(`Tab with id ${tabId} not found`);
      return;
    }

    if (targetId === 'remove-from-parent') {
      removeFromParent(this, sourceData, props);
      return;
    }

    if (targetId === 'move-as-child') {
      moveAsChild(this, sourceData, props);
      return;
    }

    moveToTarget(this, sourceData, targetId, props);
  }

  moveTabToPosition(tabId: TTabId, position: TabMovePosition) {
    const sourceData = this.getTab(tabId);
    if (!sourceData) {
      scopeLog.error(`Tab with id ${tabId} not found`);
      return;
    }

    moveTabToPosition(this, sourceData, position);
  }

  /**
   * Adds a tab to the internal lookup tables so `getTab` and
   * `getTabByWebContentsId` can find it. Used by core flows and by the
   * `helpers.move` module after moving a tab between containers. Not part of
   * the public API — meant for internal callers within the `browser` package.
   */
  indexTab(window: Window, desktop: Desktop, tabContainer: TabContainer, tab: Tab): void {
    this._tabIndex.set(tab.id, { window, desktop, tabContainer, tab });
    if (!tab.isDestroyed) {
      this._webContentsIndex.set(tab.webContentsId, tab.id);
    }
  }

  /** @see {@link Browser.indexTab} */
  unindexTab(tabId: TTabId): void {
    const entry = this._tabIndex.get(tabId);
    if (entry) {
      if (!entry.tab.isDestroyed) {
        this._webContentsIndex.delete(entry.tab.webContentsId);
      }
      this._tabIndex.delete(tabId);
    }
  }

  private _disposeTabResources(tab: Tab, window: Window, removeFromIndex = false): void {
    if (removeFromIndex) {
      this.unindexTab(tab.id);
    }
    if (!tab.isDestroyed) {
      this.removeWebContentsIndex(tab.webContentsId);
    }
    tab.setLoading(false);
    tab.disposeTransientState();
    tab.eventsRegistered = false;

    const hasTabView = window.hasView(tab.viewId);
    window.removeAllTabViews(tab.id);
    if (!hasTabView && !tab.isDestroyed) {
      tab.closeWebContents();
    }

    this.mediaManager.removeSession(tab.id);
  }

  /** @see {@link Browser.indexTab} */
  indexTabContainer(window: Window, desktop: Desktop, tabContainer: TabContainer): void {
    this._tabContainerIndex.set(tabContainer.id, { window, desktop, tabContainer });
  }

  /** @see {@link Browser.indexTab} */
  unindexTabContainer(tabContainerId: TTabContainerId): void {
    this._tabContainerIndex.delete(tabContainerId);
  }

  private _loadTabIntoContainer(
    newWindow: Window,
    desktop: Desktop,
    tabContainer: TabContainer,
    tabStore: ISessionTab,
  ): void {
    const partition =
      tabStore.url && tabStore.url.startsWith(`${INTERNAL_PROTOCOL}://`)
        ? partitions.internal
        : partitions.get(tabStore.partitionId) || partitions.default;

    const tab = tabContainer.createTab(tabStore.id, {
      partition,
      title: tabStore.title,
      customTitle: tabStore.customTitle,
      url: tabStore.url,
      closedAt: tabStore.closedAt,
      openTabsAsChild: tabStore.openTabsAsChild,
      emoji: tabStore.emoji,
      pinnedUrl: tabStore.pinnedUrl,
      favicon: this.favicons.getLastTabFavicon(tabStore.id),
    });

    this.indexTab(newWindow, desktop, tabContainer, tab);
  }

  private _loadTabContainer(
    newWindow: Window,
    desktop: Desktop,
    parent: TabContainer | null,
    tcStore: ISessionTabContainer,
  ): void {
    const tabContainer =
      parent !== null
        ? parent.createChildTabContainer(tcStore.id, {
            divider: tcStore.divider,
            childrenCollapsed: tcStore.childrenCollapsed,
          })
        : desktop.createTabContainer(tcStore.id, {
            divider: tcStore.divider,
            childrenCollapsed: tcStore.childrenCollapsed,
          });

    this.indexTabContainer(newWindow, desktop, tabContainer);

    for (const tabStore of tcStore.tabs) {
      this._loadTabIntoContainer(newWindow, desktop, tabContainer, tabStore);
    }

    for (const childStore of tcStore.children) {
      this._loadTabContainer(newWindow, desktop, tabContainer, childStore);
    }
  }

  reindexWebContents(tab: Tab): void {
    if (!tab.isDestroyed) {
      this._webContentsIndex.set(tab.webContentsId, tab.id);
    }
  }

  removeWebContentsIndex(webContentsId: number): void {
    this._webContentsIndex.delete(webContentsId);
  }

  getTab(id: TTabId): IWinDesConTab | null {
    return this._tabIndex.get(id) || null;
  }

  getTabByWebContentsId(webContentsId: number): IWinDesConTab | null {
    const tabId = this._webContentsIndex.get(webContentsId);
    if (!tabId) {
      return null;
    }
    return this._tabIndex.get(tabId) || null;
  }

  get selectedTab(): IWinDesConTab | null {
    const activeWindow = this.activeWindow;
    if (!activeWindow) return null;
    const selected = activeWindow.selectedTab;
    if (!selected) return null;
    return {
      window: activeWindow,
      desktop: selected.desktop,
      tabContainer: selected.tabContainer,
      tab: selected.tab,
    };
  }

  get selectedDesktop(): IWinDes | null {
    const activeWindow = this.activeWindow;
    if (!activeWindow) {
      return null;
    }
    return { window: activeWindow, desktop: activeWindow.selectedDesktop };
  }

  getTabContainer(id: TTabContainerId): IWinDesCon | null {
    return this._tabContainerIndex.get(id) || null;
  }

  getTabContainerIds(): TTabContainerId[] {
    return Array.from(this._tabContainerIndex.keys());
  }

  get tabs(): IWinDesConTab[] {
    return Array.from(this._tabIndex.values());
  }

  closeTabPreview(tabId: TTabId) {
    const parentTabData = this.getTab(tabId);
    if (!parentTabData) {
      scopeLog.warn(`Tab with id ${tabId} not found for closing preview`);
      return;
    }

    const tabPreview = parentTabData.tab.tabPreview;
    if (!tabPreview) {
      scopeLog.warn(`No preview tab found for Tab ID ${parentTabData.tab.id}`);
      return;
    }

    parentTabData.window.removeView(tabPreview.tab.viewId);
    parentTabData.window.removeView(tabPreview.viewId);

    parentTabData.tab.setTabPreview(null);

    tabPreview.closeWebContents();

    parentTabData.window.renderViews();

    this.eventsChannel.emit('tabpreview:closed', parentTabData.window);
  }

  acceptTabPreview(tabId: TTabId) {
    const parentTabData = this.getTab(tabId);
    if (!parentTabData) {
      scopeLog.warn(`Tab with id ${tabId} not found for accepting preview`);
      return;
    }

    const tabPreview = parentTabData.tab.tabPreview;
    if (!tabPreview) {
      scopeLog.warn(`No preview tab found for Tab ID ${parentTabData.tab.id}`);
      return;
    }

    const tabContainer = parentTabData.desktop.createTabContainer(
      this.idGenerator.nextTabContainerId,
    );
    this.indexTabContainer(parentTabData.window, parentTabData.desktop, tabContainer);

    tabContainer.addTab(tabPreview.tab);
    this.indexTab(parentTabData.window, parentTabData.desktop, tabContainer, tabPreview.tab);
    tabContainer.selectTab(tabPreview.tab.id);
    parentTabData.desktop.selectTabContainer(tabContainer.id);

    tabPreview.tab.clearParent();
    tabPreview.tab.setIsTabPreview(false);

    parentTabData.window.removeView(tabPreview.viewId);
    tabPreview.closeWebContents();

    parentTabData.tab.setTabPreview(null);

    parentTabData.window.renderViews();

    this.eventsChannel.emit('tabpreview:accepted', parentTabData.window, {
      desktop: parentTabData.desktop,
      tabContainer: parentTabData.tabContainer,
      tab: tabPreview.tab,
    });
  }

  splitTabPreview(tabId: TTabId) {
    const parentTabData = this.getTab(tabId);
    if (!parentTabData) {
      scopeLog.warn(`Tab with id ${tabId} not found for splitting preview`);
      return;
    }

    const tabPreview = parentTabData.tab.tabPreview;
    if (!tabPreview) {
      scopeLog.warn(`No preview tab found for Tab ID ${parentTabData.tab.id}`);
      return;
    }

    parentTabData.tabContainer.addTab(tabPreview.tab);
    this.indexTab(
      parentTabData.window,
      parentTabData.desktop,
      parentTabData.tabContainer,
      tabPreview.tab,
    );
    parentTabData.tabContainer.selectTab(tabPreview.tab.id);
    parentTabData.desktop.selectTabContainer(parentTabData.tabContainer.id);

    tabPreview.tab.clearParent();
    tabPreview.tab.setIsTabPreview(false);

    parentTabData.window.removeView(tabPreview.viewId);
    tabPreview.closeWebContents();

    parentTabData.tab.setTabPreview(null);

    parentTabData.window.renderViews();

    this.eventsChannel.emit('tabpreview:split', parentTabData.window, {
      desktop: parentTabData.desktop,
      tabContainer: parentTabData.tabContainer,
      tab: tabPreview.tab,
    });
  }

  permanentlyCloseTab(desktop: Desktop, tabContainer: TabContainer, tabId: TTabId) {
    this.unindexTab(tabId);
    tabContainer.deleteTab(tabId);
    this.favicons.deleteFavicon(tabId);
    history.delete(tabId);
    this.tabTags.removeTab(tabId);

    if (tabContainer.tabs.length === 0) {
      this.unindexTabContainer(tabContainer.id);
      desktop.deleteTabContainer(tabContainer.id);
      if (desktop.selectedTabContainer?.id === tabContainer.id) {
        desktop.selectTabContainer(null);
      }
      // When a child empties out (e.g. last tab was private/extension),
      // detach it from its parent so the tree stays consistent.
      if (tabContainer.parent) {
        tabContainer.parent.removeChild(tabContainer.id);
      }
    }
  }

  /**
   * Mark tab as closed and remove its webContents from the index.
   * The tab will be removed from the UI on the next render cycle, allowing any close animations to play smoothly.
   *
   * @param id - The ID of the tab to close
   * @returns true if the tab was found and closed, false otherwise
   */
  async closeTab(id: TTabId, props: { emit?: boolean } = { emit: true }): Promise<boolean> {
    const result = this.getTab(id);
    if (!result || result.tab.isClosed) {
      return false;
    }

    const { tab, window, tabContainer, desktop } = result;

    if (tab.tabPreview) {
      this.closeTabPreview(tab.id);
    }

    window.clearFloatingTab(tab.id);

    if (tab.partition.private || tab.isExtension) {
      this.permanentlyCloseTab(desktop, tabContainer, tab.id);
    } else {
      tab.markAsClosed();
    }

    if (tabContainer.isClosed) {
      desktop.selectTabContainer(null);
      tabContainer.selectTab(null);
    }

    this._disposeTabResources(tab, window);
    window.renderViews();

    // Soft-close keeps the container in parent.children (it just goes
    // isClosed). The container is only detached from its parent when
    // permanentlyCloseTab empties it (private/extension tabs).
    for (const tc of tabContainer.children) {
      for (const tab of tc.tabs) {
        this.closeTab(tab.id, { emit: false });
      }
    }

    if (props.emit) {
      this.eventsChannel.emit('window:tab-did-close', window);
    }

    this.scheduleTrimClosedTabs();

    return true;
  }

  unsplitTabContainer(tabContainerId: TTabContainerId) {
    const result = this.getTabContainer(tabContainerId);
    if (!result) {
      scopeLog.warn(`Tab container with id ${tabContainerId} not found for unsplitting`);
      return;
    }

    const { window, desktop, tabContainer } = result;

    if (!tabContainer.isSplit) {
      scopeLog.warn(`Tab container with id ${tabContainerId} is not split`);
      return;
    }

    const lastTab = tabContainer.popTab();
    if (!lastTab) {
      scopeLog.warn(`No tabs found in tab container with id ${tabContainerId} for unsplitting`);
      return;
    }

    this.unindexTab(lastTab.id);

    const newTabContainer = desktop.createTabContainer(this.idGenerator.nextTabContainerId, {
      justAfter: tabContainer.id,
    });
    this.indexTabContainer(window, desktop, newTabContainer);

    newTabContainer.addTab(lastTab);
    this.indexTab(window, desktop, newTabContainer, lastTab);

    window.renderViews();
    window.selectTab(lastTab.id);

    this.eventsChannel.emit('tabcontainer:did-unsplit', window, desktop);
  }

  get tabIndex(): Map<TTabId, IWinDesConTab> {
    return this._tabIndex;
  }

  showWelcome() {
    Menu.setApplicationMenu(minimumMenu());
    this._installedMenu = null;
    scopeLog.info('Showing welcome window');
    this._welcomeWindow = new WelcomeWindow(this);
  }

  setWelcomeWindow(win: WelcomeWindow | null) {
    this._welcomeWindow = win;
  }

  get welcomeWindow(): WelcomeWindow | null {
    return this._welcomeWindow;
  }

  openTabPreview(win: Window, parent: Tab, url: string) {
    if (safeBrowsing.check(url)) {
      this.openURL(url, { selectTab: true });
      return;
    }

    const previewTab = new Tab(this, this.idGenerator.nextTabId, {
      partition: parent.partition,
      suspended: false,
      parent,
    });

    previewTab.setIsTabPreview(true);
    previewTab.setVisible(true);
    previewTab.loadURL(url);

    const tabPreview = new TabPreview(parent, previewTab);
    parent.setTabPreview(tabPreview);

    win.addView(tabPreview);
    win.addView(tabPreview.tab);

    win.renderViews();

    this.toRenderer.refreshTabContainers(win);
    this.refreshMainMenu();
  }

  get closedTabs(): IWinDesConTab[] {
    return this.tabs.filter((t) => t.tab.isClosed);
  }

  get hasClosedTabs(): boolean {
    return this.tabs.some((t) => t.tab.isClosed);
  }

  isInternalSession(ses: unknown): boolean {
    return partitions.isInternal(ses);
  }

  isTabAccessible(tabData: IWinDesConTab): boolean {
    return !tabData.window.isDesktopLocked(tabData.desktop);
  }

  get accessibleClosedTabs(): IWinDesConTab[] {
    return this.closedTabs.filter((t) => this.isTabAccessible(t));
  }

  get hasAccessibleClosedTabs(): boolean {
    return this.tabs.some((t) => t.tab.isClosed && this.isTabAccessible(t));
  }

  get recentlyClosedTabs(): IWinDesConTab[] {
    return this.accessibleClosedTabs.sort((a, b) => (b.tab.closedAt || 0) - (a.tab.closedAt || 0));
  }

  get mostRecentlyClosedTab(): IWinDesConTab | null {
    return this.recentlyClosedTabs[0] ?? null;
  }

  scheduleTrimClosedTabs(): Promise<void> {
    if (this._closedTabsTrim) {
      return this._closedTabsTrim;
    }

    this._closedTabsTrim = new Promise<void>((resolve) => {
      setImmediate(() => {
        try {
          this.trimClosedTabs();
        } catch (err) {
          scopeLog.error('trimClosedTabs failed:', err);
        } finally {
          this._closedTabsTrim = null;
          resolve();
        }
      });
    });

    return this._closedTabsTrim;
  }

  /**
   * Bound the closed-tabs history to `closedTabsMaxLength` (default 30). Each
   * soft-closed tab keeps its session data in memory and is re-serialized on
   * every closedTabs() read, so an unbounded list would grow without limit
   * within a session and on every restore. The oldest closed tabs beyond the
   * cap are permanently dropped (their containers empty out and detach).
   */
  trimClosedTabs() {
    const maxLength = config.getProperty('closedTabsMaxLength');
    const closedTabs = this.closedTabs;
    if (closedTabs.length <= maxLength) {
      return;
    }

    closedTabs.sort((a, b) => (a.tab.closedAt || 0) - (b.tab.closedAt || 0));
    const overflow = closedTabs.length - maxLength;
    for (const closedTab of closedTabs.slice(0, overflow)) {
      this.permanentlyCloseTab(closedTab.desktop, closedTab.tabContainer, closedTab.tab.id);
    }
  }

  saveSession() {
    if (this.windows.length === 0) {
      scopeLog.warn('No windows to save in session');
      return;
    }

    const session = new Session(this);
    session.save();

    for (const result of this.tabs) {
      if (result.tab.suspended || result.tab.partition.private) {
        continue;
      }
      result.tab.saveHistory();
    }
  }
}
