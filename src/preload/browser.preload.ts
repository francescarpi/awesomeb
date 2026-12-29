import type {
  TWindowId,
  TSplitDividerId,
  TEntityType,
  TMenuType,
  THistoryDirection,
  ITabContainer,
  IURLTabData,
  ITab,
  TPage,
  TTabId,
  TTabTagId,
  TFindInPageAction,
  IFindInPageResult,
  IBookmark,
  IBookmarksBarItem,
  IBookmarksImportResult,
  IBookmarksImportSource,
  IDownloads,
  ITabSwitcherTab,
  TMarksAction,
  IConfig,
  IContextualModalParams,
  TExtensionId,
  IToolbarExtension,
  TDesktopId,
  TTabPreviewAction,
  ILayoutData,
  IDesktop,
  IDesktopLockData,
  TPermissions,
  TShortcutMapId,
  TShortcutId,
  IVisitHistoryResponse,
  TFindUrlResult,
  IAbout,
  IMediaSession,
  TMediaAction,
  ICall,
  TCallAction,
  IAppUpdaterInfo,
  IBookmarkEntry,
  IWebStoreInstallPrompt,
  IFloatingTabData,
  TFloatingTabAction,
} from '~/types';
import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import i18next from 'i18next';
import type { Resource, i18n as I18nInstance } from 'i18next';

//--------------------------------------------------------------------------------------
const abModal = {
  close: (winId: TWindowId) => {
    ipcRenderer.send('modal:close', { winId });
  },
  open: (winId: TWindowId, page: TPage) => {
    ipcRenderer.send('modal:open', { winId, page });
  },
  openContextual: (winId: TWindowId, page: TPage, params: IContextualModalParams) => {
    ipcRenderer.send('modal:open-contextual', { winId, page, params });
  },
  closeContextual: (winId: TWindowId) => {
    ipcRenderer.send('modal:close-contextual', { winId });
  },
  resize: (winId: TWindowId, width: number, height: number) => {
    ipcRenderer.send('modal:resize', { winId, width, height });
  },
};

//--------------------------------------------------------------------------------------
const abEntities = {
  fetch: async (winId: TWindowId, entity: TEntityType) => {
    return await ipcRenderer.invoke('entities:fetch', { winId, entity });
  },
};

//--------------------------------------------------------------------------------------
const abCommands = {
  perform: async (winId: TWindowId, trigger: string, params?: Record<string, unknown>) => {
    await ipcRenderer.invoke('commands:perform', { winId, trigger, params });
  },
};

//--------------------------------------------------------------------------------------
const abDesktops = {
  onRefresh: (callback: (event: IpcRendererEvent, desktops: IDesktop[]) => void) => {
    ipcRenderer.on('desktops:refresh-visible', callback);
  },
  select: (winId: TWindowId, desktopId: string) => {
    ipcRenderer.send('desktops:select', { winId, desktopId });
  },
  getTheme: async (winId: TWindowId) => {
    return await ipcRenderer.invoke('desktops:get-theme', { winId });
  },
  onThemeRefresh: (callback: (event: IpcRendererEvent, theme: unknown) => void) => {
    ipcRenderer.on('desktop:theme-refresh', callback);
  },
  onRefreshSelected: (callback: (event: IpcRendererEvent, desktopId: TDesktopId) => void) => {
    ipcRenderer.on('desktops:refresh-selected', callback);
  },
  all: async (winId: TWindowId) => {
    return await ipcRenderer.invoke('desktops:all', { winId });
  },
  swap: (winId: TWindowId, desktopId: TDesktopId, targetDesktopId: TDesktopId) => {
    ipcRenderer.send('desktops:swap', { winId, desktopId, targetDesktopId });
  },
  getLockData: async (winId: TWindowId) => {
    return await ipcRenderer.invoke('desktops:get-lock-data', { winId });
  },
  onLockRefresh: (callback: (event: IpcRendererEvent, data: IDesktopLockData) => void) => {
    ipcRenderer.on('desktop-lock:refresh', callback);
  },
  unlock: async (winId: TWindowId, password: string) => {
    return await ipcRenderer.invoke('desktops:unlock', { winId, password });
  },
  leaveLocked: (winId: TWindowId) => {
    ipcRenderer.send('desktops:leave-locked', { winId });
  },
  setPassword: async (winId: TWindowId, desktopId: TDesktopId, password: string) => {
    return await ipcRenderer.invoke('desktops:set-password', { winId, desktopId, password });
  },
  removePassword: async (winId: TWindowId, desktopId: TDesktopId, password: string) => {
    return await ipcRenderer.invoke('desktops:remove-password', { winId, desktopId, password });
  },
};

//--------------------------------------------------------------------------------------
const abWindow = {
  readyToShow: (winId: TWindowId) => {
    ipcRenderer.send('window:ready-to-show', { winId });
  },
  onRefreshLayoutData: (callback: (event: IpcRendererEvent, data: ILayoutData) => void) => {
    ipcRenderer.on('window:refresh-layout-data', callback);
  },
  getLayoutData: (winId: TWindowId): Promise<ILayoutData> => {
    return ipcRenderer.invoke('window:get-layout-data', { winId });
  },
  setReducedMotion: (winId: TWindowId, reduced: boolean) => {
    ipcRenderer.send('window:set-reduced-motion', { winId, reduced });
  },
  resizeSidebar: (winId: TWindowId, width: number) => {
    ipcRenderer.send('window:resize-sidebar', { winId, width });
  },
  resetSidebarWidth: (winId: TWindowId) => {
    ipcRenderer.send('window:reset-sidebar-width', { winId });
  },
  resizeSplit: (winId: TWindowId, divider: TSplitDividerId, size: number) => {
    ipcRenderer.send('window:resize-split', { winId, divider, size });
  },
  resetSplitSize: (winId: TWindowId, divider: TSplitDividerId) => {
    ipcRenderer.send('window:reset-split-size', { winId, divider });
  },
};

//--------------------------------------------------------------------------------------
const abMenu = {
  contextMenu: (winId: TWindowId, type: TMenuType, params: Record<string, unknown>) => {
    ipcRenderer.send('menu:context-menu', { winId, type, params });
  },
};

//--------------------------------------------------------------------------------------
const abTabs = {
  getTabContainers: (winId: TWindowId) => {
    return ipcRenderer.invoke('tabs:get-tab-containers', { winId });
  },
  onRefreshTabContainers: (
    callback: (event: IpcRendererEvent, tabContainers: ITabContainer[]) => void,
  ) => {
    ipcRenderer.on('tabs:refresh', callback);
  },
  onRefreshOne: (callback: (event: IpcRendererEvent, tab: ITab) => void) => {
    ipcRenderer.on('tabs:refresh-one', callback);
  },
  onOpenEmojiPicker: (callback: (event: IpcRendererEvent, tabId: TTabId) => void) => {
    ipcRenderer.on('tabs:open-emoji-picker', (_event, tabId) => callback(_event, tabId));
  },
  getHistory: (winId: TWindowId, tabId: TTabId, direction: THistoryDirection) => {
    return ipcRenderer.invoke('tabs:get-history', { winId, tabId, direction });
  },
  setEmoji: (tabId: TTabId, emoji: string | null) => {
    ipcRenderer.send('tabs:set-emoji', { tabId, emoji });
  },
  closeFindInTab: (tabId: TTabId) => {
    ipcRenderer.send('tabs:close-find-in-tab', { tabId });
  },
  findInPageAction: (tabId: TTabId, action: TFindInPageAction, query: string) => {
    return ipcRenderer.invoke('tabs:find-in-page-action', { tabId, action, query });
  },
  onRefreshFindInPage: (
    callback: (event: IpcRendererEvent, result: IFindInPageResult | null) => void,
  ) => {
    ipcRenderer.on('tabs:refresh-find-in-page', callback);
  },
  onFindInPageHasFocus: (callback: (event: IpcRendererEvent) => void) => {
    ipcRenderer.on('tab:find-in-page-has-focus', callback);
  },
  retryFailed: (tabId: TTabId) => {
    ipcRenderer.send('tabs:retry-failed', { tabId });
  },
  login: (winId: TWindowId, tabId: TTabId, data: { username: string; password: string } | null) => {
    ipcRenderer.send('tabs:login', { winId, tabId, data });
  },
  clientCertificate: (winId: TWindowId, tabId: TTabId, fingerprint: string | null) => {
    ipcRenderer.send('tabs:client-certificate', { winId, tabId, fingerprint });
  },
  trustCertificateError: (tabId: TTabId) => {
    ipcRenderer.send('tabs:trust-certificate-error', { tabId });
  },
  proceedSafeBrowsingWarning: (tabId: TTabId) => {
    ipcRenderer.send('tabs:proceed-safe-browsing-warning', { tabId });
  },
  leaveSafeBrowsingWarning: (tabId: TTabId) => {
    ipcRenderer.send('tabs:leave-safe-browsing-warning', { tabId });
  },
  grantPermission: (winId: TWindowId, tabId: TTabId, value: boolean) => {
    ipcRenderer.send('tabs:grant-permission', { winId, tabId, value });
  },
  tabPreviewAction: (tabId: TTabId, action: TTabPreviewAction) => {
    ipcRenderer.send('tabs:tab-preview-action', { tabId, action });
  },
  close: async (winId: TWindowId, tabIds: TTabId[]) => {
    return await ipcRenderer.invoke('tabs:close', { winId, tabIds });
  },
};

//--------------------------------------------------------------------------------------
const abFloatingTab = {
  get: (winId: TWindowId): Promise<IFloatingTabData | null> => {
    return ipcRenderer.invoke('floating-tab:get', { winId });
  },
  setBounds: (
    winId: TWindowId,
    bounds: { x: number; y: number; width: number; height: number },
  ): Promise<{ x: number; y: number; width: number; height: number } | null> => {
    return ipcRenderer.invoke('floating-tab:set-bounds', { winId, bounds });
  },
  action: (winId: TWindowId, action: TFloatingTabAction) => {
    ipcRenderer.send('floating-tab:action', { winId, action });
  },
  onRefresh: (callback: (event: IpcRendererEvent, data: IFloatingTabData | null) => void) => {
    ipcRenderer.on('floating-tab:refresh', callback);
  },
};

//--------------------------------------------------------------------------------------
const abAutomation = {
  context: (winId: TWindowId) => {
    return ipcRenderer.invoke('automation:context', { winId });
  },
  listTabs: (winId: TWindowId) => {
    return ipcRenderer.invoke('automation:list-tabs', { winId });
  },
  wakeTab: (winId: TWindowId, tabId: TTabId) => {
    return ipcRenderer.invoke('automation:wake-tab', { winId, tabId });
  },
  openTab: (winId: TWindowId, url: string) => {
    return ipcRenderer.invoke('automation:open-tab', { winId, url });
  },
};

//--------------------------------------------------------------------------------------
const abUrlBar = {
  get: (winId: TWindowId) => {
    return ipcRenderer.invoke('urlbar:get', { winId });
  },
  onRefresh: (callback: (event: IpcRendererEvent, urlInfo: IURLTabData) => void) => {
    ipcRenderer.on('urlbar:refresh', callback);
  },
};

//--------------------------------------------------------------------------------------
const abBookmarks = {
  add: async (
    winId: TWindowId,
    parentFolderId: string,
    newFolderName: string | null,
    entries: IBookmarkEntry[],
  ) => {
    return await ipcRenderer.invoke('bookmarks:add', {
      winId,
      parentFolderId,
      newFolderName,
      entries,
    });
  },
  get: async (): Promise<IBookmark[]> => {
    return await ipcRenderer.invoke('bookmarks:get');
  },
  update: async (bookmarksList: IBookmark[]) => {
    await ipcRenderer.invoke('bookmarks:update', { bookmarksList });
  },
  open: async (bookmarkId: string) => {
    ipcRenderer.send('bookmarks:open', { bookmarkId });
  },
  copyToClipboard: async (bookmarkId: string) => {
    ipcRenderer.send('bookmarks:copy-to-clipboard', { bookmarkId });
  },
  onDidChange: (callback: () => void) => {
    ipcRenderer.on('bookmarks:did-change', () => callback());
  },
  importSources: async (): Promise<IBookmarksImportSource[]> => {
    return await ipcRenderer.invoke('bookmarks:import-sources', {});
  },
  importFrom: async (sourceId: string): Promise<IBookmarksImportResult> => {
    return await ipcRenderer.invoke('bookmarks:import', { sourceId });
  },
  importFile: async (): Promise<IBookmarksImportResult> => {
    return await ipcRenderer.invoke('bookmarks:import-file', {});
  },
  openDiskAccessSettings: () => {
    ipcRenderer.send('bookmarks:open-disk-access-settings', {});
  },
  getBar: async (winId: TWindowId): Promise<IBookmarksBarItem[]> => {
    return await ipcRenderer.invoke('bookmarks:get-bar', { winId });
  },
  openFromBar: (winId: TWindowId, bookmarkId: string, currentTab: boolean) => {
    ipcRenderer.send('bookmarks:open-from-bar', { winId, bookmarkId, currentTab });
  },
  onRefreshBar: (callback: (items: IBookmarksBarItem[]) => void) => {
    ipcRenderer.on('bookmarks:refresh-bar', (_event, items) => callback(items));
  },
};

//--------------------------------------------------------------------------------------
const abVisitHistory = {
  get: async (page?: number, query?: string): Promise<IVisitHistoryResponse> => {
    return await ipcRenderer.invoke('visit-history:get', { page, query });
  },
  deleteAll: async (): Promise<void> => {
    await ipcRenderer.invoke('visit-history:delete-all', {});
  },
  deleteUrls: async (urls: string[]): Promise<void> => {
    await ipcRenderer.invoke('visit-history:delete-urls', { urls });
  },
  open: (url: string) => {
    ipcRenderer.send('visit-history:open', { url });
  },
  autocompleteUrls: async (query: string): Promise<TFindUrlResult[]> => {
    return await ipcRenderer.invoke('visit-history:find', { query });
  },
};

//--------------------------------------------------------------------------------------
const abDownloads = {
  onRefresh: (callback: (event: IpcRendererEvent, data: IDownloads) => void) => {
    ipcRenderer.on('downloads:refresh', callback);
  },
  onCompleted: (callback: (event: IpcRendererEvent) => void) => {
    ipcRenderer.on('downloads:completed', callback);
  },
  openPage: (winId: TWindowId) => {
    ipcRenderer.send('downloads:open-page', { winId });
  },
  action: (savePath: string, action: 'cancel' | 'pause' | 'resume' | 'open', winId?: TWindowId) => {
    ipcRenderer.send('downloads:action', { savePath, action, winId });
  },
  get: async (winId?: TWindowId) => {
    return await ipcRenderer.invoke('downloads:get', { winId });
  },
  clearCompleted: () => {
    ipcRenderer.send('downloads:clear-completed');
  },
};

//--------------------------------------------------------------------------------------
const abFavicons = {
  get: (winId: TWindowId, tabId: TTabId) => {
    return ipcRenderer.invoke('favicons:get', { winId, tabId });
  },
};

//--------------------------------------------------------------------------------------
const abTabSwitcher = {
  close: (winId: TWindowId) => {
    ipcRenderer.send('tabswitcher:close', { winId });
  },
  refresh: (callback: (event: IpcRendererEvent, tabs: ITabSwitcherTab[]) => void) => {
    ipcRenderer.on('tabswitcher:refresh', callback);
  },
  get: (winId: TWindowId) => {
    return ipcRenderer.invoke('tabswitcher:get', { winId });
  },
};

//--------------------------------------------------------------------------------------
const abTabMarks = {
  close: (winId: TWindowId) => {
    ipcRenderer.send('tabmarks:close', { winId });
  },
  get: (winId: TWindowId) => {
    return ipcRenderer.invoke('tabmarks:get', { winId });
  },
  perform: (winId: TWindowId, action: TMarksAction) => {
    return ipcRenderer.invoke('tabmarks:perform', { winId, action });
  },
  onChangeVisibility: (callback: (event: IpcRendererEvent, visible: boolean) => void) => {
    ipcRenderer.on('tabmarks:change-visibility', callback);
  },
};

//--------------------------------------------------------------------------------------
const abTabTags = {
  assign: (winId: TWindowId, tabId: TTabId, tagId: TTabTagId) => {
    return ipcRenderer.invoke('tabtags:assign', { winId, tabId, tagId });
  },
};

//--------------------------------------------------------------------------------------
const abCertificates = {
  info: (winId: TWindowId) => {
    return ipcRenderer.invoke('certificates:info', { winId });
  },
};

//--------------------------------------------------------------------------------------
const abConfig = {
  get: (params: { winId?: TWindowId; tabId?: TTabId }) => {
    return ipcRenderer.invoke('config:get', params);
  },
  getConfigInfo: () => {
    return ipcRenderer.invoke('config:get-config-folder', {});
  },
  openConfigFolder: () => {
    return ipcRenderer.send('config:open-config-folder', {});
  },
  save: (config: IConfig) => {
    return ipcRenderer.invoke('config:save', { config });
  },
  createTag: (winId: TWindowId, name: string, color: string) => {
    return ipcRenderer.invoke('config:create-tag', { winId, name, color });
  },
  saveTags: (tags: { name: string; color: string }[]) => {
    return ipcRenderer.invoke('config:save-tags', { tags });
  },
  deleteTag: (tagId: string) => {
    return ipcRenderer.invoke('config:delete-tag', { tagId });
  },
  selectDownloadFolder: () => {
    return ipcRenderer.invoke('config:select-download-folder', {});
  },
  refresh: (callback: (event: IpcRendererEvent, config: IConfig) => void) => {
    ipcRenderer.on('config:refresh', callback);
  },
};

//--------------------------------------------------------------------------------------
const abExtensions = {
  get: (winId?: TWindowId) => {
    return ipcRenderer.invoke('extensions:get', { winId });
  },
  active: (winId?: TWindowId) => {
    return ipcRenderer.invoke('extensions:active', { winId });
  },
  refresh: () => {
    return ipcRenderer.invoke('extensions:refresh');
  },
  toggle: (id: TExtensionId) => {
    return ipcRenderer.invoke('extensions:toggle', { id });
  },
  uninstall: (id: TExtensionId) => {
    return ipcRenderer.invoke('extensions:uninstall', { id });
  },
  onRefresh: (callback: (event: IpcRendererEvent, extensions: IToolbarExtension[]) => void) => {
    ipcRenderer.on('extensions:on-refresh', callback);
  },
  openPopup: (winId: TWindowId, extensionId: TExtensionId, x: number, y: number) => {
    ipcRenderer.send('extensions:open-popup', { winId, extensionId, x, y });
  },
  closePopup: (winId: TWindowId) => {
    ipcRenderer.send('extensions:close-popup', { winId });
  },
};

//--------------------------------------------------------------------------------------
const abPrompts = {
  response: (winId: TWindowId, response: unknown) => {
    ipcRenderer.send('prompts:response', { winId, response });
  },
};

//--------------------------------------------------------------------------------------
const abWebStore = {
  getInstallPrompt: (winId: TWindowId): Promise<IWebStoreInstallPrompt | null> => {
    return ipcRenderer.invoke('webstore:install-prompt-get', { winId });
  },
  respondInstallPrompt: (winId: TWindowId, accepted: boolean): Promise<boolean> => {
    return ipcRenderer.invoke('webstore:install-prompt-respond', { winId, accepted });
  },
};

//--------------------------------------------------------------------------------------
const abPermissions = {
  get: () => {
    return ipcRenderer.invoke('permissions:get', {});
  },
  save: (permissions: TPermissions) => {
    return ipcRenderer.invoke('permissions:save', { permissions });
  },
};

//--------------------------------------------------------------------------------------
const abShortcuts = {
  maps: () => {
    return ipcRenderer.invoke('shortcuts:maps', {});
  },
  override: (mapId: TShortcutMapId, shortcutId: TShortcutId, key: string) => {
    return ipcRenderer.invoke('shortcuts:override', { mapId, shortcutId, key });
  },
  active: (winId: TWindowId) => {
    return ipcRenderer.invoke('shortcuts:active', { winId });
  },
  onChange: (
    callback: (event: IpcRendererEvent, payload: { shortcutId: TShortcutId; key: string }) => void,
  ) => {
    ipcRenderer.on('shortcuts:changed', callback);
  },
};

//--------------------------------------------------------------------------------------
const abDebug = {
  webContents: () => {
    return ipcRenderer.invoke('debug:webcontents', {});
  },
  tabIndex: () => {
    return ipcRenderer.invoke('debug:tabindex', {});
  },
};

//--------------------------------------------------------------------------------------
const abBrowser = {
  about: (winId: TWindowId): Promise<IAbout> => {
    return ipcRenderer.invoke('about:get', { winId });
  },
};

//--------------------------------------------------------------------------------------
const abWelcome = {
  ready: (): void => {
    ipcRenderer.send('welcome:ready', {});
  },
  addSearchEnginedAndInitiate: (name: string, url: string): void => {
    ipcRenderer.send('welcome:add-search-engine-and-initiate', { name, url });
  },
};

//--------------------------------------------------------------------------------------
const abStarRequest = {
  close: (winId: TWindowId, openRepo: boolean): void => {
    ipcRenderer.send('star-request:close', { winId, openRepo });
  },
};

//--------------------------------------------------------------------------------------
const abMedia = {
  onRefresh: (callback: (event: IpcRendererEvent, session: IMediaSession | null) => void) => {
    ipcRenderer.on('media:session-update', callback);
  },
  get: (winId: TWindowId) => {
    return ipcRenderer.invoke('media:get', { winId });
  },
  action: (winId: TWindowId, tabId: TTabId, action: TMediaAction) => {
    ipcRenderer.send('media:action', { winId, tabId, action });
  },
  onRefreshCall: (callback: (event: IpcRendererEvent, call: ICall | null) => void) => {
    ipcRenderer.on('media:call-update', callback);
  },
  getCall: (winId: TWindowId) => {
    return ipcRenderer.invoke('media:get-call', { winId });
  },
  callAction: (winId: TWindowId, tabId: TTabId, action: TCallAction) => {
    ipcRenderer.send('media:call-action', { winId, tabId, action });
  },
};

//--------------------------------------------------------------------------------------
const abAppUpdater = {
  onRefreshVersionAvailable: (
    callback: (event: IpcRendererEvent, data: IAppUpdaterInfo) => void,
  ) => {
    ipcRenderer.on('appupdater:version-available', callback);
  },
  versionAvailable: (winId: TWindowId) => {
    return ipcRenderer.invoke('appupdater:version-available', { winId });
  },
  install: (winId: TWindowId) => {
    ipcRenderer.send('appupdater:install', { winId });
  },
  download: (winId: TWindowId) => {
    ipcRenderer.send('appupdater:download', { winId });
  },
};

//--------------------------------------------------------------------------------------
type I18nBundle = Record<string, Record<string, unknown>>;
type RendererI18nBundle = { locale: string; hash: string; namespaces: I18nBundle };
type I18nCacheMetadata = { locale: string; hash: string };

const I18N_STORAGE_KEY = 'awesomeb:i18n-bundle';

/** Max consecutive bundle IPC failures before giving up and routing every
 * subsequent abI18n.t call to the per-key i18n:t fallback permanently. A
 * transient failure (e.g. a single race during the main process boot) is
 * recovered on the next call; a permanent failure (corrupted locale file,
 * missing handler) stops wasting IPC round trips. */
const MAX_BUNDLE_FETCH_ATTEMPTS = 3;

let i18nBundle: RendererI18nBundle | null = null;
let preloadI18n: I18nInstance | null = null;
let i18nBundlePromise: Promise<RendererI18nBundle | null> | null = null;
let bundleFetchAttempts = 0;

function getI18nCacheMetadata(): I18nCacheMetadata | null {
  if (typeof window === 'undefined') return null;

  const params = new URLSearchParams(window.location.search);
  const locale = params.get('i18nLocale');
  const hash = params.get('i18nHash');
  return locale && hash ? { locale, hash } : null;
}

function readCachedI18nBundle(metadata: I18nCacheMetadata): RendererI18nBundle | null {
  if (typeof window === 'undefined') return null;

  try {
    const serialized = window.localStorage.getItem(I18N_STORAGE_KEY);
    if (!serialized) return null;

    const cached = JSON.parse(serialized) as Partial<RendererI18nBundle>;
    if (
      cached.locale !== metadata.locale ||
      cached.hash !== metadata.hash ||
      cached.namespaces === undefined
    ) {
      return null;
    }

    return cached as RendererI18nBundle;
  } catch {
    return null;
  }
}

function writeCachedI18nBundle(bundle: RendererI18nBundle): void {
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.setItem(I18N_STORAGE_KEY, JSON.stringify(bundle));
  } catch {
    // Storage is an optional optimization; IPC remains the source of truth.
  }
}

async function createPreloadI18n(bundle: RendererI18nBundle): Promise<I18nInstance> {
  const instance = i18next.createInstance();
  await instance.init({
    lng: bundle.locale,
    fallbackLng: false,
    supportedLngs: [bundle.locale],
    ns: Object.keys(bundle.namespaces),
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    returnNull: false,
    resources: {
      [bundle.locale]: bundle.namespaces,
    } as Resource,
  });
  return instance;
}

// Fetches the renderer namespaces (pages + common) once per window; subsequent
// abI18n.t calls resolve locally and never touch the main process.
async function ensureI18nBundle(params: {
  winId?: TWindowId;
  tabId?: TTabId;
}): Promise<RendererI18nBundle | null> {
  if (i18nBundle !== null) return i18nBundle;
  if (bundleFetchAttempts >= MAX_BUNDLE_FETCH_ATTEMPTS) {
    // Permanent failure — stop retrying, every key falls back to i18n:t.
    return null;
  }
  if (i18nBundlePromise === null) {
    const metadata = getI18nCacheMetadata();
    const cached = metadata ? readCachedI18nBundle(metadata) : null;
    if (cached !== null) {
      i18nBundlePromise = createPreloadI18n(cached)
        .then((instance) => {
          preloadI18n = instance;
          i18nBundle = cached;
          return cached;
        })
        .catch(() => {
          i18nBundlePromise = null;
          return null;
        });
      return i18nBundlePromise;
    }

    const props = params.winId
      ? { winId: params.winId }
      : params.tabId
        ? { tabId: params.tabId }
        : {};
    i18nBundlePromise = ipcRenderer
      .invoke('i18n:get-bundle', props)
      .then(async (bundle: RendererI18nBundle) => {
        preloadI18n = await createPreloadI18n(bundle);
        i18nBundle = bundle;
        writeCachedI18nBundle(bundle);
        return bundle;
      })
      .catch((error) => {
        bundleFetchAttempts++;
        if (bundleFetchAttempts >= MAX_BUNDLE_FETCH_ATTEMPTS) {
          console.warn(
            '[abI18n] bundle fetch failed',
            MAX_BUNDLE_FETCH_ATTEMPTS,
            'times, falling back to i18n:t permanently for this window',
            error,
          );
        } else {
          console.error('[abI18n] failed to fetch renderer bundle, retrying', error);
        }
        i18nBundlePromise = null;
        return null;
      });
  }
  return i18nBundlePromise;
}

// Only survives for keys the bundle does not cover (should be ~none in
// practice); parametrized keys now resolve against the bundle, so this cache
// no longer grows unbounded as it did pre-bundle.
const i18nCache = new Map<string, string>();

const abI18n = {
  t: async (
    params: { winId?: TWindowId; tabId?: TTabId },
    keys: { key: string; params?: Record<string, unknown> }[],
  ) => {
    const cacheKey = (k: string, p?: Record<string, unknown>) => `${k}:${JSON.stringify(p ?? {})}`;

    const result: Record<string, string> = {};
    const misses: { key: string; params?: Record<string, unknown> }[] = [];

    const bundle = await ensureI18nBundle(params);
    if (bundle !== null) {
      for (const entry of keys) {
        if (preloadI18n?.exists(entry.key, entry.params)) {
          result[entry.key] = preloadI18n.t(entry.key, entry.params ?? {});
        } else {
          misses.push(entry);
        }
      }
    } else {
      misses.push(...keys);
    }

    if (misses.length > 0) {
      const props = params.winId
        ? { winId: params.winId }
        : params.tabId
          ? { tabId: params.tabId }
          : {};
      const unresolved: { key: string; params?: Record<string, unknown> }[] = [];
      for (const entry of misses) {
        const ck = cacheKey(entry.key, entry.params);
        const cached = i18nCache.get(ck);
        if (cached !== undefined) {
          result[entry.key] = cached;
        } else {
          unresolved.push(entry);
        }
      }
      if (unresolved.length > 0) {
        const resolved = await ipcRenderer.invoke('i18n:t', { ...props, keys: unresolved });
        for (const entry of unresolved) {
          if (entry.key in resolved) {
            i18nCache.set(cacheKey(entry.key, entry.params), resolved[entry.key]);
            result[entry.key] = resolved[entry.key];
          }
        }
      }
    }

    return result;
  },
};

//--------------------------------------------------------------------------------------
const abSidebar = {
  onChangeDrag: (callback: (event: IpcRendererEvent, isDragable: boolean) => void) => {
    ipcRenderer.on('sidebar:change-drag', callback);
  },
  openPeek: (winId: TWindowId) => {
    ipcRenderer.send('sidebar-peek:open', { winId });
  },
  peekReady: (winId: TWindowId) => {
    ipcRenderer.send('sidebar-peek:ready', { winId });
  },
  setPeekDragging: (winId: TWindowId, dragging: boolean) => {
    ipcRenderer.send('sidebar-peek:dragging', { winId, dragging });
  },
};

//--------------------------------------------------------------------------------------
const abTooltip = {
  show: (winId: TWindowId, tooltip: string, x: number, y: number) => {
    ipcRenderer.send('tooltip:show', { winId, tooltip, x, y });
  },
  hide: (winId: TWindowId) => {
    ipcRenderer.send('tooltip:hide', { winId });
  },
};

//--------------------------------------------------------------------------------------
contextBridge.exposeInMainWorld('abModal', abModal);
contextBridge.exposeInMainWorld('abEntities', abEntities);
contextBridge.exposeInMainWorld('abCommands', abCommands);
contextBridge.exposeInMainWorld('abDesktops', abDesktops);
contextBridge.exposeInMainWorld('abWindow', abWindow);
contextBridge.exposeInMainWorld('abMenu', abMenu);
contextBridge.exposeInMainWorld('abTabs', abTabs);
contextBridge.exposeInMainWorld('abUrlBar', abUrlBar);
contextBridge.exposeInMainWorld('abBookmarks', abBookmarks);
contextBridge.exposeInMainWorld('abVisitHistory', abVisitHistory);
contextBridge.exposeInMainWorld('abDownloads', abDownloads);
contextBridge.exposeInMainWorld('abFavicons', abFavicons);
contextBridge.exposeInMainWorld('abFloatingTab', abFloatingTab);
contextBridge.exposeInMainWorld('abTabSwitcher', abTabSwitcher);
contextBridge.exposeInMainWorld('abTabMarks', abTabMarks);
contextBridge.exposeInMainWorld('abTabTags', abTabTags);
contextBridge.exposeInMainWorld('abCertificates', abCertificates);
contextBridge.exposeInMainWorld('abConfig', abConfig);
contextBridge.exposeInMainWorld('abExtensions', abExtensions);
contextBridge.exposeInMainWorld('abPrompts', abPrompts);
contextBridge.exposeInMainWorld('abPermissions', abPermissions);
contextBridge.exposeInMainWorld('abWebStore', abWebStore);
contextBridge.exposeInMainWorld('abShortcuts', abShortcuts);
contextBridge.exposeInMainWorld('abDebug', abDebug);
contextBridge.exposeInMainWorld('abBrowser', abBrowser);
contextBridge.exposeInMainWorld('abWelcome', abWelcome);
contextBridge.exposeInMainWorld('abStarRequest', abStarRequest);
contextBridge.exposeInMainWorld('abMedia', abMedia);
contextBridge.exposeInMainWorld('abAppUpdater', abAppUpdater);
contextBridge.exposeInMainWorld('abI18n', abI18n);
contextBridge.exposeInMainWorld('abSidebar', abSidebar);
contextBridge.exposeInMainWorld('abTooltip', abTooltip);
contextBridge.exposeInMainWorld('abAutomation', abAutomation);
