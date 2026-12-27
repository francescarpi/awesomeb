import type {
  IEntity,
  IDesktopEntity,
  IThemeEntity,
  IPartitionEntity,
  ITabContainer,
  IURLTabData,
  ITab,
  ITabEntity,
  TFindInPageId,
  IFindInPageResult,
  ITabContainerEntity,
  IBookmarkEntity,
  IBookmark,
  IBookmarksBarItem,
  IDownloads,
  ITabSwitcherTab,
  IExtensions,
  IDesktop,
  IDebugWebContent,
  TWindowId,
  IAbout,
  IDebugTabIndex,
  IDesConTab,
  IConTab,
  IConfigTag,
  ITheme,
  IDesktopLockData,
  ISplitDivider,
  ILayoutData,
  IFloatingTabData,
  ITabHistoryEntry,
  THistoryDirection,
  ICall,
} from '~/types';
import { EBookmarkType, EDownloadStatus } from '~/types';
import {
  Browser,
  config,
  Desktop,
  getCommands,
  getThemes,
  Tab,
  TabContainer,
  Window,
  partitions,
  Layouts,
} from '@/core';
import dayjs from 'dayjs';
import { MAX_TAB_HISTORY_ENTRIES, TAB_HISTORY_FAVICON_SIZE } from '~/constants';
import { extensionsPath } from '@/paths';
import { type WebContentsView, type WebContents, app } from 'electron';
import { webContentsMemoryAndCPU, getPartitionInfo } from './helpers';
import { currentLocale, t } from '~/i18n';
import { localizeExtensions } from '@/core/extensions/messages';

export class BrowserRenderer {
  constructor(private readonly browser: Browser) {}

  commandsEntities(): IEntity[] {
    return getCommands(this.browser).map((cmd) => ({
      id: cmd.trigger,
      label: cmd.name(),
      extra: cmd.description(),
    }));
  }

  desktopsEntities(window: Window): IDesktopEntity[] {
    return window.desktops.map((desk) => ({
      id: desk.id.toString(),
      label: desk.label,
      selected: desk.id === window.selectedDesktop.id,
      requireAttention: desk.requireAttention,
      hasTabs: desk.hasTabs,
      hasActiveTabs: desk.hasActiveTabs,
      shortName: desk.shortName,
      longName: desk.longName,
    }));
  }

  layoutData(window: Window, options?: { animated?: boolean }): ILayoutData {
    const selectedTab = window.selectedTab;
    return {
      sidebarCollapsed: window.sidebarCollapsed,
      areaMaximized: window.areaMaximized,
      bookmarksBarVisible: window.bookmarksBarVisible,
      hasVisibleTabs: window.hasTabsVisible,
      // Use the target bounds: while an animation is running the view reports
      // the intermediate geometry, which is not what the renderer needs.
      selectedTabBounds: selectedTab ? selectedTab.tab.targetBounds : null,
      selectedTabPartitionColor: selectedTab ? selectedTab.tab.partition.color : null,
      sidebarWidth: window.sidebarWidth,
      sidebarPeek: {
        enabled: window.sidebarPeek.enabled,
        width: window.expandedSidebarWidth,
        windowWidth: window.bounds.width,
      },
      splitDividers: this.splitDividers(window),
      animated: !!options?.animated,
    };
  }

  splitDividers(window: Window): ISplitDivider[] {
    const selected = window.visibleSelectedTab;
    if (!selected || window.fullScreen || !selected.tabContainer.isSplit) {
      return [];
    }
    const { tabContainer } = selected;
    return tabContainer.layout.calculateDividers(
      window.tabsArea,
      tabContainer.visibleTabs.length,
      tabContainer.splitSizes,
    );
  }

  desktopLock(window: Window): IDesktopLockData {
    const desktop = window.selectedDesktop;
    return {
      visit: window.desktopVisit,
      desktopLabel: desktop.label,
      canGoBack: window.fallbackDesktop !== null,
      theme: this.theme(desktop),
      desktops: this.desktops(window).filter((desk) => !desk.selected),
    };
  }

  theme(desktop: Desktop): ITheme {
    return {
      primary: desktop.theme.primary,
      secondary: desktop.theme.secondary,
      degrees: desktop.theme.degrees,
      chrome: desktop.theme.chrome,
    };
  }

  themesEntities(window: Window): IThemeEntity[] {
    const themes = getThemes();

    const selectedDesktop = window.selectedDesktop;
    const result: IThemeEntity[] = [];

    for (const [name, theme] of themes.entries()) {
      result.push({
        id: name,
        label: theme.chrome?.name ?? name.charAt(0).toUpperCase() + name.slice(1),
        selected: selectedDesktop.theme?.name === name,
        primary: theme.primary,
        secondary: theme.secondary,
        degrees: theme.degrees,
        image: theme.chrome?.backgroundImage,
      });
    }

    return result;
  }

  searchEnginesEntities(): IEntity[] {
    const searchEngines = config.getProperty('searchEngines');

    return searchEngines.map((engine) => ({
      id: engine.code,
      label: engine.label,
    }));
  }

  partitionsEntities(): IPartitionEntity[] {
    const selectedTabResult = this.browser.selectedTab;
    return partitions.all.map((partition) => ({
      id: partition.id,
      label: partition.name,
      color: partition.color,
      selected: selectedTabResult?.tab.partition.id === partition.id,
    }));
  }

  targetsEntities(
    window: Window,
    props?: { action?: 'newWindow' | 'move' | 'duplicate'; contextMenuOfTab?: IConTab },
  ): IEntity[] {
    const selectedTab = window.selectedTab;
    const selectedDesktop = window.selectedDesktop;

    const TARGET_NEW_WINDOW = { id: 'new-window', label: t('targets.newWindow') };
    const TARGET_NEW_WINDOW_LEFT = { id: 'new-window-left', label: t('targets.newWindowLeft') };
    const TARGET_NEW_WINDOW_RIGHT = { id: 'new-window-right', label: t('targets.newWindowRight') };
    const TARGET_CURRENT_DESK_WIN = { id: 'current-desktop-window', label: t('targets.newTab') };
    const TARGET_CURRENT_TAB = { id: 'current-tab', label: t('targets.currentTab') };
    const TARGET_AFTER_CURRENT = { id: 'after-current', label: t('targets.newFollowingTab') };
    const TARGET_SPLIT_TAB = { id: 'split-tab', label: t('targets.splitIntoSelectedTab') };
    const TARGET_AT_END = { id: 'current-desktop-window', label: t('targets.atEnd') };
    const TARGET_JUST_AFTER = { id: 'after-current', label: t('targets.justAfter') };
    const TARGET_REMOVE_FROM_PARENT = {
      id: 'remove-from-parent',
      label: t('targets.removeFromParent'),
    };
    const TARGET_MOVE_AS_CHILD = {
      id: 'move-as-child',
      label: t('targets.moveAsChild'),
    };
    const TARGET_WINDOWS = this.browser.windows
      .filter((win) => win.id !== window.id)
      .map((win) => ({
        id: `window-${win.id}`,
        label: t('targets.window', { id: win.id }),
      }));
    const TARGET_DESKTOPS = window.desktops
      .filter((desk) => desk.id !== selectedDesktop.id)
      .map((desk) => ({
        id: `desktop-${desk.id}`,
        label: t('targets.desktop', { label: desk.label }),
      }));
    const TARGET_ALL_DESKTOPS = window.desktops.map((desk) => ({
      id: `desktop-${desk.id}`,
      label: t('targets.desktop', { label: desk.label }),
    }));

    const newWindowOption = [TARGET_NEW_WINDOW, TARGET_NEW_WINDOW_LEFT, TARGET_NEW_WINDOW_RIGHT];

    switch (props?.action) {
      case 'newWindow': {
        return newWindowOption;
      }
      case 'move': {
        let result: IEntity[] = [];
        if (props?.contextMenuOfTab?.tabContainer.parent) {
          result.push(TARGET_REMOVE_FROM_PARENT);
        }

        if (
          selectedTab &&
          props?.contextMenuOfTab &&
          selectedTab.tab.id !== props.contextMenuOfTab.tab.id
        ) {
          result.push(TARGET_SPLIT_TAB);
        }

        if (
          selectedTab &&
          selectedTab.tab.openTabsAsChild &&
          props?.contextMenuOfTab &&
          selectedTab.tab.id !== props.contextMenuOfTab.tab.id
        ) {
          result.push(TARGET_MOVE_AS_CHILD);
        }

        result = [...result, ...newWindowOption, ...TARGET_WINDOWS, ...TARGET_DESKTOPS];
        return result;
      }
      case 'duplicate': {
        return [
          TARGET_AT_END,
          TARGET_JUST_AFTER,
          ...newWindowOption,
          ...TARGET_WINDOWS,
          ...TARGET_ALL_DESKTOPS,
        ];
      }
    }

    let result: IEntity[] = [TARGET_CURRENT_DESK_WIN];

    if (selectedTab) {
      result = [...result, TARGET_CURRENT_TAB, TARGET_AFTER_CURRENT, TARGET_SPLIT_TAB];
    }

    result = [...result, ...newWindowOption, ...TARGET_WINDOWS, ...TARGET_DESKTOPS];

    return result;
  }

  tabContainers(window: Window): ITabContainer[] {
    const tabContainers: ITabContainer[] = [];

    for (const desktop of window.desktops) {
      if (window.isDesktopLocked(desktop)) {
        continue;
      }

      let shortcutCounter = 0;
      const selectedTabContainer = desktop.selectedTabContainer;
      for (const tc of desktop.tabContainers) {
        let shortcut: number | null = null;
        if (shortcutCounter < 9 && !tc.isClosed) {
          shortcutCounter++;
          shortcut = shortcutCounter;
        }

        tabContainers.push({
          id: tc.id,
          shortcut,
          desktopId: desktop.id,
          selected: selectedTabContainer?.id === tc.id,
          divider: tc.divider,
          isClosed: tc.isClosed,
          tabs: tc.tabs
            .filter((t) => !t.isClosed)
            .map((tab) => this.tab(window, desktop, selectedTabContainer, tab)),
          isSplit: tc.hasSplitTabs,
          collapseChildren: tc.childrenCollapsed,
          children: tc.children.map((tcc) => ({
            id: tcc.id,
            selected: selectedTabContainer?.id === tcc.id,
            tabs: tcc.tabs
              .filter((t) => !t.isClosed)
              .map((tab) => this.tab(window, desktop, selectedTabContainer, tab)),
            desktopId: desktop.id,
            isClosed: tcc.isClosed,
            isSplit: tcc.hasSplitTabs,
          })),
        });
      }
    }
    return tabContainers;
  }

  tab(window: Window, desktop: Desktop, selectedTabContainer: TabContainer | null, tab: Tab): ITab {
    return {
      id: tab.id,
      desktopId: desktop.id,
      windowId: window.id,
      title: tab.title,
      url: tab.url,
      selected: selectedTabContainer?.selectedTab?.id === tab.id,
      partition: {
        name: tab.partition.name,
        color: tab.partition.color,
        private: tab.partition.private,
      },
      suspended: tab.suspended,
      loading: tab.loading,
      hasTabPreview: tab.hasTabPreview,
      requireAttention: tab.requireAttention,
      isMuted: tab.isMuted,
      favicon: tab.favicon,
      isClosed: tab.isClosed,
      openTabsAsChild: tab.openTabsAsChild,
      floating: window.isFloatingTab(tab.id),
      isInternal: tab.isInternal,
      emoji: tab.emoji,
      tags: this.browser.tabTags
        .get(tab.id)
        .map((tagId) => config.getProperty('tags').find((t) => t.id === tagId))
        .filter((t): t is IConfigTag => !!t)
        .map((t) => ({ name: t.name, color: t.color, textColor: t.textColor })),
    };
  }

  floatingTabData(window: Window): IFloatingTabData | null {
    const data = window.floatingTab;
    if (!data || window.isDesktopLocked(data.desktop)) {
      return null;
    }

    const { desktop, tab } = data;
    return {
      tabId: tab.id,
      url: tab.url ?? '',
      title: tab.title,
      favicon: tab.favicon,
      loading: tab.loading,
      desktopId: desktop.id,
      desktopLabel: desktop.longName || desktop.shortName || '',
      collapsed: window.floatingCollapsed,
      bounds: window.floatingFrameBounds,
    };
  }

  call(window: Window): ICall | null {
    const calls = Array.from(this.browser.mediaManager.calls).reverse();

    for (const [tabId, { microphone, camera }] of calls) {
      const owner = this.browser.getTab(tabId);
      if (
        !owner ||
        window.selectedTab?.tab.id === tabId ||
        owner.window.isDesktopLocked(owner.desktop)
      ) {
        continue;
      }
      return { tabId, title: owner.tab.title, favicon: owner.tab.favicon, microphone, camera };
    }

    return null;
  }

  urlBarData(tabData: IDesConTab | null): IURLTabData {
    if (!tabData) {
      return {
        safe: true,
        url: '',
        loading: false,
        tabId: -1,
        canGoBack: false,
        canGoForward: false,
        hasURL: false,
        hasSplit: false,
        isInternal: false,
      };
    }

    return {
      safe: tabData.tab.safe,
      url: tabData.tab.url || '',
      loading: tabData.tab.loading,
      tabId: tabData.tab.id,
      canGoBack: tabData.tab.canGoBack,
      canGoForward: tabData.tab.canGoForward,
      hasURL: !!tabData.tab.url,
      hasSplit: tabData.tabContainer.isSplit,
      isInternal: tabData.tab.isInternal,
    };
  }

  tabHistory(tab: Tab, direction: THistoryDirection): ITabHistoryEntry[] {
    return tab
      .historyEntries(direction)
      .slice(0, MAX_TAB_HISTORY_ENTRIES)
      .map((entry) => ({
        ...entry,
        title: entry.title || entry.url,
        favicon:
          this.browser.favicons
            .findFaviconByUrl(entry.url, { size: TAB_HISTORY_FAVICON_SIZE })
            ?.toDataURL() ?? null,
      }));
  }

  tabsEntities(window: Window): ITabEntity[] {
    const tabs = this.browser.tabs;
    const selectedDesktop = window.selectedDesktop;
    const selectedTab = selectedDesktop.selectedTabContainer?.selectedTab;

    return tabs
      .filter((t) => !t.tab.isClosed && this.browser.isTabAccessible(t))
      .map((item) => ({
        id: item.tab.id.toString(),
        label: item.tab.title,
        selected: selectedTab?.id === item.tab.id,
        url: item.tab.url,
        partitionId: item.tab.partition.id,
        partitionColor: item.tab.partition.color,
        lastAccessed: item.tab.lastAccessed,
        suspended: item.tab.suspended,
        extra: `Desktop: ${item.desktop.label}`,
        isDimmed: item.tab.suspended,
        desktopId: item.desktop.id,
        windowId: window.id,
        emoji: item.tab.emoji,
        pinnedUrl: item.tab.pinnedUrl,
      }));
  }

  findInPageResult(tab: Tab, requestId: TFindInPageId): IFindInPageResult | null {
    const findInPage = tab.findInPage;
    if (!findInPage) {
      return null;
    }

    const search = findInPage.getSearch(requestId);
    if (!search || !search.result) {
      return null;
    }

    return {
      requestId: search.requestId,
      query: search.query,
      activeMatch: search.result.activeMatchOrdinal,
      matches: search.result.matches,
    };
  }

  tabContainersEntities(window: Window): ITabContainerEntity[] {
    const desktop = window.selectedDesktop;
    if (window.isDesktopLocked(desktop)) {
      return [];
    }

    const selectedTabContainer = desktop.selectedTabContainer;
    return desktop.tabContainers.map((tc) => ({
      id: tc.id.toString(),
      label: tc.tabs.map((t) => t.title).join(' | '),
      selected: selectedTabContainer?.id === tc.id,
    }));
  }

  bookmarksEntities(): IBookmarkEntity[] {
    return this.browser.bookmarks.plainList.map((bm) => ({
      id: bm.url,
      label: bm.name,
      extra: bm.path.join('/'),
      folderId: bm.folderId,
    }));
  }

  bookmarks(): IBookmark[] {
    return this.browser.bookmarks.all;
  }

  bookmarksBar(): IBookmarksBarItem[] {
    return this.browser.bookmarks.bar.map((bookmark) => {
      const url = bookmark.type === EBookmarkType.Url ? bookmark.url : null;
      return {
        id: bookmark.id,
        type: bookmark.type,
        title: bookmark.title,
        url,
        favicon: url
          ? (this.browser.favicons.findFaviconByUrl(url, { size: 32 })?.toDataURL() ?? null)
          : null,
      };
    });
  }

  downloads(): IDownloads {
    const downloads = this.browser.downloads.all;
    const downloadsLength = downloads.length;

    const progress =
      downloadsLength === 0
        ? 0
        : Math.ceil((downloads.reduce((sum, d) => sum + d.progress, 0) / downloadsLength) * 100);

    return {
      progress,
      downloading: downloads.some((download) => download.status === EDownloadStatus.InProgress),
      activeCount: downloads.filter((download) => download.status === EDownloadStatus.InProgress)
        .length,
      items: downloads.map((download) => ({
        savePath: download.savePath,
        fileName: download.fileName,
        progress: Math.ceil(download.progress * 100),
        status: download.status,
        visited: download.visited,
        created: download.created,
      })),
    };
  }

  tabSwitcherData(window: Window): ITabSwitcherTab[] {
    const sortedTabs = window.tabs
      .filter(
        (tab) => !tab.tab.suspended && !tab.tab.isClosed && !window.isDesktopLocked(tab.desktop),
      )
      .sort((a, b) => a.tab.lastAccessed - b.tab.lastAccessed)
      .reverse();

    if (sortedTabs.length > 1) {
      const firstTab = sortedTabs[0];
      sortedTabs[0] = sortedTabs[1];
      sortedTabs[1] = firstTab;
    }

    return sortedTabs.map((tab) => ({
      id: tab.tab.id,
      title: tab.tab.title,
      partitionColor: tab.tab.partition.color,
      desktopName: tab.desktop.longName,
      emoji: tab.tab.emoji,
    }));
  }

  closedTabsEntities(): IEntity[] {
    return this.browser.accessibleClosedTabs.map((tab) => ({
      id: tab.tab.id.toString(),
      label: tab.tab.title,
      extra: dayjs(tab.tab.closedAt).format('YYYY-MM-DD HH:mm:ss'),
    }));
  }

  extensions(active = false): IExtensions {
    return {
      path: extensionsPath(),
      extensions: localizeExtensions(
        active ? this.browser.extensions.active : this.browser.extensions.all,
        currentLocale(),
      ),
    };
  }

  layoutsEntities(): IEntity[] {
    const selectedTab = this.browser.selectedTab;
    const selectedLayoutId = selectedTab?.tabContainer.layout.id;

    return Object.values(Layouts).map((layout) => ({
      id: layout.id,
      label: layout.label,
      selected: selectedLayoutId === layout.id,
    }));
  }

  desktops(window: Window) {
    const result: IDesktop[] = window.desktops.map((desk) => ({
      id: desk.id,
      shortName: desk.shortName,
      longName: desk.longName,
      selected: desk.id === window.selectedDesktop.id,
      requireAttention: desk.requireAttention,
      hasTabs: desk.hasTabs,
      hasActiveTabs: desk.hasActiveTabs,
    }));
    return result;
  }

  debugWebContents(): IDebugWebContent[] {
    const webContents: { wc: WebContents; winId: TWindowId; visible: boolean }[] = [];

    for (const win of this.browser.windows) {
      webContents.push({ winId: win.id, wc: win.bw.webContents, visible: true });

      const views = win.bw.getContentView().children as WebContentsView[];
      for (const view of views) {
        webContents.push({ winId: win.id, wc: view.webContents, visible: view.getVisible() });
      }
    }

    return webContents.map((row) => ({
      winId: row.winId,
      url: row.wc.getURL(),
      title: row.wc.getTitle(),
      pid: row.wc.getOSProcessId(),
      visible: row.visible,
      preloads: row.wc.session
        .getPreloadScripts()
        .map((p) => ({ filePath: p.filePath, type: p.type })),
      partition: getPartitionInfo(row.wc.session),
      ...webContentsMemoryAndCPU(row.wc),
    }));
  }

  debugTabIndex(): IDebugTabIndex[] {
    const response: IDebugTabIndex[] = [];

    for (const [idxTabId, tabData] of this.browser.tabIndex.entries()) {
      response.push({
        indexTabId: idxTabId,
        winId: tabData.window.id,
        desktopId: tabData.desktop.id,
        tabContainerID: tabData.tabContainer.id,
        tab: {
          id: tabData.tab.id,
          title: tabData.tab.title,
        },
      });
    }

    return response;
  }

  about(): IAbout {
    return {
      version: app.getVersion(),
      chromeVersion: process.versions.chrome,
    };
  }
}
