import type {
  TWindowId,
  ICertificateInfo,
  TSplitDividerId,
  TEntityType,
  IEntity,
  IDesktopEntity,
  TDesktopId,
  ITheme,
  TMenuType,
  THistoryDirection,
  ITabHistoryEntry,
  ITabContainer,
  TTabId,
  TTabTagId,
  ITab,
  TPage,
  IDownloads,
  ITabMark,
  TMarksAction,
  IConfig,
  IConfigTag,
  IExtension,
  IToolbarExtension,
  TExtensionId,
  TTabPreviewAction,
  ILayoutData,
  IDesktop,
  IDesktopLockData,
  TPermissions,
  IShortcutMap,
  TShortcutMapId,
  TShortcutId,
  IHistoryItem,
  IVisitHistoryResponse,
  IDebugWebContent,
  IAbout,
  IDebugTabIndex,
  IMediaSession,
  TMediaAction,
  ICall,
  TCallAction,
  IAppUpdaterInfo,
  IConfigInfo,
  IBookmarkEntry,
  IBookmarksBarItem,
  IBookmarksImportResult,
  IBookmarksImportSource,
  IWebStoreInstallPrompt,
  IFloatingTabData,
  TFloatingTabAction,
} from '~/types';
import { IpcRendererEvent } from 'electron';

export {};

declare global {
  //--------------------------------------------------------------------------------------
  const abModal: {
    close: (winId: TWindowId) => void;
    open: (winId: TWindowId, page: TPage) => void;
    openContextual: (winId: TWindowId, page: TPage, params: IContextualModalParams) => void;
    closeContextual: (winId: TWindowId) => void;
    resize: (winId: TWindowId, width: number, height: number) => void;
  };

  //--------------------------------------------------------------------------------------
  const abEntities: {
    fetch: <T>(winId: TWindowId, entity: TEntityType) => Promise<T[]>;
  };

  //--------------------------------------------------------------------------------------
  const abCommands: {
    perform: (winId: TWindowId, trigger: string, params?: Record<string, unknown>) => Promise<void>;
  };

  //--------------------------------------------------------------------------------------
  const abDesktops: {
    onRefresh: (callback: (event: IpcRendererEvent, desktops: IDesktop[]) => void) => void;
    onRefreshSelected: (callback: (event: IpcRendererEvent, desktopId: TDesktopId) => void) => void;
    select: (winId: TWindowId, desktopId: TDesktopId) => void;
    getTheme: (winId: TWindowId) => Promise<ITheme>;
    onThemeRefresh: (callback: (event: IpcRendererEvent, theme: ITheme) => void) => void;
    all: (winId: TWindowId) => Promise<IDesktop[]>;
    swap: (winId: TWindowId, desktopId: TDesktopId, targetDesktopId: TDesktopId) => void;
    getLockData: (winId: TWindowId) => Promise<IDesktopLockData>;
    onLockRefresh: (callback: (event: IpcRendererEvent, data: IDesktopLockData) => void) => void;
    unlock: (winId: TWindowId, password: string) => Promise<boolean>;
    leaveLocked: (winId: TWindowId) => void;
    setPassword: (winId: TWindowId, desktopId: TDesktopId, password: string) => Promise<boolean>;
    removePassword: (winId: TWindowId, desktopId: TDesktopId, password: string) => Promise<boolean>;
  };

  //--------------------------------------------------------------------------------------
  const abWindow: {
    readyToShow: (winId: TWindowId) => void;
    onRefreshLayoutData: (callback: (event: IpcRendererEvent, data: ILayoutData) => void) => void;
    getLayoutData: (winId: TWindowId) => Promise<ILayoutData>;
    setReducedMotion: (winId: TWindowId, reduced: boolean) => void;
    resizeSidebar: (winId: TWindowId, width: number) => void;
    resetSidebarWidth: (winId: TWindowId) => void;
    resizeSplit: (winId: TWindowId, divider: TSplitDividerId, size: number) => void;
    resetSplitSize: (winId: TWindowId, divider: TSplitDividerId) => void;
  };

  //--------------------------------------------------------------------------------------
  const abMenu: {
    contextMenu: (winId: TWindowId, type: TMenuType, params?: Record<string, unknown>) => void;
  };

  //--------------------------------------------------------------------------------------
  const abTabs: {
    getTabContainers: (winId: TWindowId) => Promise<ITabContainer[]>;
    onRefreshTabContainers: (
      callback: (event: IpcRendererEvent, tabContainers: ITabContainer[]) => void,
    ) => void;
    onRefreshOne: (callback: (event: IpcRendererEvent, tab: ITab) => void) => void;
    onOpenEmojiPicker: (callback: (event: IpcRendererEvent, tabId: TTabId) => void) => void;
    getHistory: (
      winId: TWindowId,
      tabId: TTabId,
      direction: THistoryDirection,
    ) => Promise<ITabHistoryEntry[]>;
    setEmoji: (tabId: TTabId, emoji: string | null) => void;
    closeFindInTab: (tabId: TTabId) => void;
    findInPageAction: (tabId: TTabId, action: TFindInPageAction, query: string) => void;
    onRefreshFindInPage: (
      callback: (event: IpcRendererEvent, result: IFindInPageResult | null) => void,
    ) => void;
    onFindInPageHasFocus: (callback: (event: IpcRendererEvent) => void) => void;
    retryFailed: (tabId: TTabId) => void;
    login: (
      winId: TWindowId,
      tabId: TTabId,
      data: { username: string; password: string } | null,
    ) => void;
    clientCertificate: (winId: TWindowId, tabId: TTabId, fingeprint: string | null) => void;
    trustCertificateError: (tabId: TTabId) => void;
    proceedSafeBrowsingWarning: (tabId: TTabId) => void;
    leaveSafeBrowsingWarning: (tabId: TTabId) => void;
    grantPermission: (winId: TWindowId, tabId: TTabId, value: boolean) => void;
    tabPreviewAction: (parentTabId: TTabId, action: TTabPreviewAction) => void;
    close: (winId: TWindowId, tabIds: TTabId[]) => Promise<void>;
  };

  //--------------------------------------------------------------------------------------
  const abUrlBar: {
    get: (winId: TWindowId) => Promise<IURLTabData | null>;
    onRefresh: (callback: (event: IpcRendererEvent, urlInfo: IURLTabData) => void) => void;
  };

  //--------------------------------------------------------------------------------------
  const abBookmarks: {
    add: (
      winId: TWindowId,
      parentFolderId: string,
      newFolderName: string | null,
      entries: IBookmarkEntry[],
    ) => Promise<void>;
    get: () => Promise<IBookmark[]>;
    update: (bookmarks: IBookmark[]) => Promise<void>;
    open: (bookmarkId: string) => Promise<void>;
    copyToClipboard: (bookmarkId: string) => Promise<void>;
    onDidChange: (callback: () => void) => void;
    importSources: () => Promise<IBookmarksImportSource[]>;
    importFrom: (sourceId: string) => Promise<IBookmarksImportResult>;
    importFile: () => Promise<IBookmarksImportResult>;
    openDiskAccessSettings: () => void;
    getBar: (winId: TWindowId) => Promise<IBookmarksBarItem[]>;
    openFromBar: (winId: TWindowId, bookmarkId: string, currentTab: boolean) => void;
    onRefreshBar: (callback: (items: IBookmarksBarItem[]) => void) => void;
  };

  //--------------------------------------------------------------------------------------
  const abVisitHistory: {
    get: (page?: number, query?: string) => Promise<IVisitHistoryResponse>;
    deleteAll: () => Promise<void>;
    deleteUrls: (urls: string[]) => Promise<void>;
    open: (url: string) => void;
    autocompleteUrls: (query: string) => Promise<TFindUrlResult[]>;
  };

  //--------------------------------------------------------------------------------------
  const abDownloads: {
    onRefresh: (callback: (event: IpcRendererEvent, data: IDownloads) => void) => void;
    onCompleted: (callback: (event: IpcRendererEvent) => void) => void;
    openPage: (winId: TWindowId) => void;
    action: (
      savePath: string,
      action: 'cancel' | 'pause' | 'resume' | 'open',
      winId?: TWindowId,
    ) => void;
    get: (winId?: TWindowId) => Promise<IDownloads>;
    clearCompleted: () => void;
  };

  //--------------------------------------------------------------------------------------
  const abFavicons: {
    get: (winId: TWindowId, tabId: TTabId) => Promise<string | null>;
  };

  //--------------------------------------------------------------------------------------
  const abFloatingTab: {
    get: (winId: TWindowId) => Promise<IFloatingTabData | null>;
    setBounds: (
      winId: TWindowId,
      bounds: { x: number; y: number; width: number; height: number },
    ) => Promise<{ x: number; y: number; width: number; height: number } | null>;
    action: (winId: TWindowId, action: TFloatingTabAction) => void;
    onRefresh: (callback: (event: IpcRendererEvent, data: IFloatingTabData | null) => void) => void;
  };

  //--------------------------------------------------------------------------------------
  const abTabSwitcher: {
    close: (winId: TWindowId) => void;
    refresh: (callback: (event: IpcRendererEvent, tabs: ITabSwitcherTab[]) => void) => void;
    get: (winId: TWindowId) => Promise<ITabSwitcherTab[]>;
  };

  //--------------------------------------------------------------------------------------
  const abTabMarks: {
    close: (winId: TWindowId) => void;
    get: (winId: TWindowId) => Promise<ITabMark[]>;
    perform: (winId: TWindowId, action: TMarksAction) => Promise<ITabMark[]>;
    onChangeVisibility: (callback: (event: IpcRendererEvent, visible: boolean) => void) => void;
  };

  //--------------------------------------------------------------------------------------
  const abTabTags: {
    assign: (winId: TWindowId, tabId: TTabId, tagId: TTabTagId) => Promise<TTabTagId[]>;
  };

  //--------------------------------------------------------------------------------------
  const abCertificates: {
    info: (winId: TWindowId) => Promise<ICertificateInfo | null>;
  };

  //--------------------------------------------------------------------------------------
  const abConfig: {
    get: (params: { winId?: TWindowId; tabId?: TTabId }) => Promise<IConfig>;
    getConfigInfo: () => Promise<IConfigInfo>;
    openConfigFolder: () => Promise<void>;
    save: (config: IConfig) => Promise<IConfig>;
    createTag: (winId: TWindowId, name: string, color: string) => Promise<IConfigTag | null>;
    saveTags: (tags: { name: string; color: string }[]) => Promise<IConfig | null>;
    deleteTag: (tagId: string) => Promise<IConfig>;
    selectDownloadFolder: () => Promise<string | null>;
    refresh: (callback: (event: IpcRendererEvent, config: IConfig) => void) => void;
  };

  //--------------------------------------------------------------------------------------
  const abExtensions: {
    get: (winId?: TWindowId) => Promise<IExtensions>;
    active: (winId?: TWindowId) => Promise<IExtensions>;
    refresh: () => Promise<IExtensions>;
    toggle: (id: TExtensionId) => Promise<IExtension[]>;
    uninstall: (id: TExtensionId) => Promise<IExtensions>;
    onRefresh: (
      callback: (event: IpcRendererEvent, extensions: IToolbarExtension[]) => void,
    ) => void;
    openPopup: (winId: TWindowId, extensionId: TExtensionId, x: number, y: number) => Promise<void>;
    closePopup: (winId: TWindowId) => Promise<void>;
  };

  //--------------------------------------------------------------------------------------
  const abPrompts: {
    response: (winId: TWindowId, response: unknown) => void;
  };

  //--------------------------------------------------------------------------------------
  const abWebStore: {
    getInstallPrompt: (winId: TWindowId) => Promise<IWebStoreInstallPrompt | null>;
    respondInstallPrompt: (winId: TWindowId, accepted: boolean) => Promise<boolean>;
  };

  //--------------------------------------------------------------------------------------
  const abPermissions: {
    get: () => Promise<TPermissions>;
    save: (permissions: TPermissions) => Promise<void>;
  };

  //--------------------------------------------------------------------------------------
  const abShortcuts: {
    maps: () => Promise<Record<TShortcutMapId, IShortcutMap>>;
    override: (mapId: TShortcutMapId, shortcutId: TShortcutId, key: string) => Promise<void>;
    active: (winId: TWindowId) => Promise<IShortcutMap>;
    onChange: (
      callback: (
        event: IpcRendererEvent,
        payload: { shortcutId: TShortcutId; key: string },
      ) => void,
    ) => void;
  };

  //--------------------------------------------------------------------------------------
  const abDebug: {
    webContents: () => Promise<IDebugWebContent[]>;
    tabIndex: () => Promise<IDebugTabIndex[]>;
  };

  //--------------------------------------------------------------------------------------
  const abBrowser: {
    about: (winId: TWindowId) => Promise<IAbout>;
  };

  //--------------------------------------------------------------------------------------
  const abWelcome: {
    ready: () => void;
    addSearchEnginedAndInitiate: (name: string, url: string) => void;
  };

  //--------------------------------------------------------------------------------------
  const abStarRequest: {
    close: (winId: TWindowId, openRepo: boolean) => void;
  };

  //--------------------------------------------------------------------------------------
  const abMedia: {
    onRefresh: (callback: (event, session: IMediaSession | null) => void) => void;
    get: (winId: TWindowId) => Promise<IMediaSession | null>;
    action: (winId: TWindowId, tabId: TTabId, action: TMediaAction) => void;
    onRefreshCall: (callback: (event, call: ICall | null) => void) => void;
    getCall: (winId: TWindowId) => Promise<ICall | null>;
    callAction: (winId: TWindowId, tabId: TTabId, action: TCallAction) => void;
  };

  //--------------------------------------------------------------------------------------
  const abAppUpdater: {
    onRefreshVersionAvailable: (callback: (event, data: IAppUpdaterInfo) => void) => void;
    versionAvailable: (winId: TWindowId) => Promise<IAppUpdaterInfo | null>;
    install: (winId: TWindowId) => void;
    download: (winId: TWindowId) => void;
  };

  //--------------------------------------------------------------------------------------
  const abI18n: {
    t: (
      params: { winId?: TWindowId; tabId?: TTabId },
      keys: { key: string; params?: Record<string, unknown> }[],
    ) => Promise<Record<string, string>>;
  };

  //--------------------------------------------------------------------------------------
  const abSidebar: {
    onChangeDrag: (callback: (event: IpcRendererEvent, isDragable: boolean) => void) => void;
    openPeek: (winId: TWindowId) => void;
    peekReady: (winId: TWindowId) => void;
    setPeekDragging: (winId: TWindowId, dragging: boolean) => void;
  };

  //--------------------------------------------------------------------------------------
  const abTooltip: {
    show: (winId: TWindowId, tooltip: string, x: number, y: number) => void;
    hide: (winId: TWindowId) => void;
  };
}
