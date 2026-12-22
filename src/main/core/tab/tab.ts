import { Partition, history, Browser, Window, partitions } from '@/core';
import { isRemoteDebuggingEnabled } from '@/core/automation';
import { ITabProps, TBasicAuthCallback, TCertificateCallback, TPermissionRequest } from './types';
import { TTabId } from '~/types';
import log from 'electron-log';
import { registerTabEvents } from './events';
import { FindInPage } from './find-in-page';
import { FailLoad } from './fail-load';
import { Certificate } from 'electron';
import { CertificateError } from './certificate-error';
import { SafeBrowsingWarning } from './safe-browsing-warning';
import { safeBrowsing } from '@/core/safe-browsing';
import { TabPreview } from './tab-preview';
import { UIView, type IViewBoundsOptions } from '@/ui';
import { FIND_IN_PAGE_VIEW_HEIGHT } from './constants';
import { hostOf, isInternalUrl, isSecurePageUrl, isViewSourceUrl } from './helpers';
import { appendHistoryEntry, historyVisits, navigationEntries } from '@/core/history/helpers';
import { config } from '@/core/config';
import { uiThemeBackgroundColor } from '@/core/themes/ui-theme';
import { DEFAULT_UI_THEME, LAYOUT_MARGIN } from '~/constants';

const scopeLog = log.scope('Tab');

const WEB_PAGE_BACKGROUND = '#ffffff';

function tabBackgroundColor(partition: Partition): string {
  if (partition.id !== partitions.internal.id) return WEB_PAGE_BACKGROUND;
  return uiThemeBackgroundColor(config.getProperty('uiTheme') ?? DEFAULT_UI_THEME);
}

export class Tab extends UIView {
  private readonly _partition: Partition;
  private _title: string | null = null;
  private _customTitle: string | null = null;
  private _url: string | null = null;
  private _suspended: boolean = true;
  private _loading: boolean = false;
  private _favicon: string | null = null;
  private _lastAccessed: number = Date.now();
  private _findInPage: FindInPage | null = null;
  private _requireAttention: boolean = false;
  private _failLoad: FailLoad | null = null;
  private _basicAuthCallback: TBasicAuthCallback | null = null;
  private _clientCertificatesAndCallback: [Certificate[], TCertificateCallback] | null = null;
  private readonly _untrustedCertificateHosts = new Set<string>();
  private _certificateError: CertificateError | null = null;
  private _safeBrowsingWarning: SafeBrowsingWarning | null = null;
  private readonly _permissionRequests: TPermissionRequest[] = [];
  private _parent: Tab | null = null;
  private _preview: TabPreview | null = null;
  private _eventsRegistered: boolean = false;
  private _zoomStep: number = 0;
  private static readonly MIN_ZOOM_STEP = -5;
  private static readonly MAX_ZOOM_STEP = 9;
  private _closedAt: number | null = null;
  private _isTabPreview: boolean = false;
  private _openTabsAsChild: boolean = false;
  private _emoji: string | null = null;
  private _pinnedUrl: string | null = null;
  private _mutedOnSuspend: boolean = false;
  private _loadInterruptedOnSuspend: boolean = false;

  constructor(
    public readonly browser: Browser,
    public readonly id: TTabId,
    props: ITabProps,
  ) {
    super(`tab-${id}#`, {
      visible: false,
      borderRadius: 12,
      backgroundColor: tabBackgroundColor(props.partition),
      session: props.partition.ses,
    });

    this._partition = props.partition;
    this._title = props.title ?? null;
    this._customTitle = props.customTitle ?? null;
    this._url = props.url ?? null;
    this._suspended = props.suspended ?? true;
    this._parent = props.parent ?? null;
    this._favicon = props.favicon ?? null;
    this._closedAt = props.closedAt ?? null;
    this._lastAccessed = props.lastAccessed ?? this._lastAccessed;
    this._openTabsAsChild = props.openTabsAsChild ?? false;
    this._emoji = props.emoji ?? null;
    this._pinnedUrl = props.pinnedUrl ?? null;

    registerTabEvents(browser, this);
  }

  checkVisibility(window: Window) {
    const selectedTab = window.visibleSelectedTab;
    const visibleTabs: number[] = [];

    if (selectedTab) {
      const tabContainer = selectedTab.tabContainer;
      for (const tab of tabContainer.tabs) {
        visibleTabs.push(tab.id);
        if (tab.tabPreview) {
          visibleTabs.push(tab.tabPreview.tab.id);
        }
      }
    }

    const floating = window.floatingTabContentShown?.tab === this;
    if (window.floatingFullScreen) {
      this.setVisible(floating);
      return;
    }

    this.setVisible(visibleTabs.includes(this.id) || floating);
  }

  refreshBounds(window: Window, options?: IViewBoundsOptions) {
    const floating = window.floatingTabContentShown?.tab === this;
    if (floating && !window.fullScreen) {
      const content = window.floatingContentBounds;
      if (this.findInPage) {
        content.height -= FIND_IN_PAGE_VIEW_HEIGHT + LAYOUT_MARGIN;
      }
      this.webContentsView.setBorderRadius(8);
      this.setBounds(content);
      return;
    }

    const selectedTab = window.selectedTab;

    // Calculate bounds...
    const bounds = window.bounds;
    if (window.fullScreen) {
      this.setBounds(
        {
          x: 0,
          y: 0,
          width: bounds.width,
          height: bounds.height,
        },
        options,
      );
      this.webContentsView.setBorderRadius(0);
      return;
    }

    this.webContentsView.setBorderRadius(12);

    let { x, y, width, height } = window.tabsArea;

    if (selectedTab?.tabContainer.isSplit) {
      const tabContainer = selectedTab.tabContainer;
      const position = tabContainer.layout.calculateBounds(
        { x, y, width, height },
        tabContainer.visibleTabs.length,
        tabContainer.getVisibleTabPosition(this.id),
        tabContainer.splitSizes,
      );

      x = position.x;
      y = position.y;
      width = position.width;
      height = position.height;
    }

    if (this.findInPage) {
      height -= FIND_IN_PAGE_VIEW_HEIGHT + LAYOUT_MARGIN;
    }

    if (this.isTabPreview) {
      // Adjust position inside the preview layout
      x += 16;
      y += 16;
      width -= 65;
      height -= 16 * 2;
    }

    // Apply bounds
    this.setBounds(
      {
        x,
        y,
        width,
        height,
      },
      options,
    );
  }

  get partition(): Partition {
    return this._partition;
  }

  get title(): string {
    return this._customTitle || this._title || this._url || 'Untitled';
  }

  get rawTitle(): string {
    return this._title || 'Untitled';
  }

  get pageTitle(): string | null {
    return this._title;
  }

  setTitle(title: string): boolean {
    if (this._title === title || isViewSourceUrl(this.url)) {
      return false;
    }

    const sanitizedTitle = title.trim();

    this._title = sanitizedTitle === '' ? null : sanitizedTitle;

    this.browser.eventsChannel.emit('tab:title-did-change', this);

    return true;
  }

  setFavicon(favicon: string): boolean {
    if (this._favicon === favicon) {
      return false;
    }

    this._favicon = favicon;
    this.browser.eventsChannel.emit('tab:favicon-did-change', this);
    return true;
  }

  get emoji(): string | null {
    return this._emoji;
  }

  setEmoji(emoji: string | null): boolean {
    if (this._emoji === emoji) {
      return false;
    }

    this._emoji = emoji;
    this.browser.eventsChannel.emit('tab:emoji-did-change', this);
    return true;
  }

  get pinnedUrl(): string | null {
    return this._pinnedUrl;
  }

  setPinnedUrl(pinnedUrl: string | null) {
    this._pinnedUrl = pinnedUrl;
  }

  get url(): string | null {
    return this._url;
  }

  setUrl(url: string) {
    if (this._url === url || url === 'about:blank' || isViewSourceUrl(this.url)) {
      return;
    }

    scopeLog.debug(`Tab ${this.id} URL changed to ${url}`);
    this._url = url;
    this.browser.eventsChannel.emit('tab:url-did-change', this);
  }

  get suspended(): boolean {
    return this._suspended;
  }

  get loading(): boolean {
    return this._loading;
  }

  get webContentsLoading(): boolean {
    if (this.isDestroyed) {
      return false;
    }
    return this.webContents.isLoading();
  }

  setLoading(loading: boolean) {
    if (this._loading === loading) {
      return;
    }

    this._loading = loading;
    this.browser.eventsChannel.emit('tab:loading-did-change', this);
  }

  get favicon(): string | null {
    return this._favicon;
  }

  get hasTabPreview(): boolean {
    return !!this._preview;
  }

  get requireAttention(): boolean {
    return this._requireAttention;
  }

  setRequireAttention(requireAttention: boolean) {
    if (this._requireAttention === requireAttention) {
      return;
    }

    if (requireAttention && this.isMuted) {
      // If muted, we don't want to require attention because the user won't hear it anyway
      return;
    }

    this._requireAttention = requireAttention;
    this.browser.eventsChannel.emit('tab:require-attention-did-change', this);
  }

  get customTitle(): string | null {
    return this._customTitle;
  }

  setCustomTitle(customTitle: string | null) {
    if (this._customTitle === customTitle) {
      return;
    }

    if (typeof customTitle === 'string' && customTitle.trim() === '') {
      this._customTitle = null;
    } else {
      this._customTitle = customTitle;
    }

    this.browser.eventsChannel.emit('tab:title-did-change', this);
  }

  activate() {
    if (this._suspended) {
      this._suspended = false;
    }
  }

  async loadURL(url: string) {
    if (this.isInternal && !isInternalUrl(url)) {
      scopeLog.warn(`Refused to load ${url} in internal Tab ${this.id}`);
      return;
    }
    if (this.guardNavigation(url)) {
      return;
    }
    this.clearSafeBrowsingWarning();
    this.setBackgroundColor(tabBackgroundColor(this._partition));
    this._url = url;
    try {
      await this.webContents.loadURL(url);
    } catch (error) {
      scopeLog.error(`Failed to load URL ${url} in tab`);
    }
  }

  resume() {
    this.setBackgroundColor(tabBackgroundColor(this._partition));

    if (this.isDestroyed) {
      scopeLog.debug('Tab is destroyed, refreshing web contents view');
      this.refreshWebContentsView();
    }

    if (this._mutedOnSuspend) {
      if (!this.isDestroyed) {
        this.webContents.setAudioMuted(false);
      }
      this._mutedOnSuspend = false;
    }

    this.browser.reindexWebContents(this);

    registerTabEvents(this.browser, this);

    this._suspended = false;
    this._closedAt = null;
  }

  async loadHistoryOrURL() {
    if (!this.isDestroyed && this.webContents.navigationHistory.getAllEntries().length > 0) {
      const loadInterrupted = this._loadInterruptedOnSuspend;
      this._loadInterruptedOnSuspend = false;

      if (this._pinnedUrl && this.webContents.getURL() !== this._pinnedUrl) {
        await this.loadURL(this._pinnedUrl);
      } else if (loadInterrupted) {
        this.webContents.reload();
      }
      return;
    }

    scopeLog.info(
      `Attempting to restore navigation history for Tab ${this.id} with WebContents ID ${this.webContentsId}`,
    );

    if (this._pinnedUrl) {
      this._url = this._pinnedUrl;
    }

    const savedHistory = history.get(this.id);
    if (savedHistory && savedHistory.entries.length > 0) {
      const tabHistory = this._pinnedUrl
        ? appendHistoryEntry(savedHistory, this._pinnedUrl)
        : savedHistory;
      this.historyVisits = historyVisits(tabHistory);
      await this.webContents.navigationHistory
        .restore({ index: tabHistory.index, entries: navigationEntries(tabHistory) })
        .catch((error) => {
          scopeLog.error(
            `Failed to restore navigation history for Tab ${this.id} with WebContents ID ${this.webContentsId}. ` +
              `Error: ${error.message}`,
          );
        });
      return;
    }

    scopeLog.debug(
      `No navigation history found for Tab ${this.id} with WebContents ID ${this.webContentsId}`,
    );

    if (this._url) {
      scopeLog.debug(
        `Loading URL ${this._url} for Tab ${this.id} with WebContents ID ${this.webContentsId}`,
      );
      await this.loadURL(this._url);
      return;
    }

    throw new Error('Cannot resume tab without URL');
  }

  suspend() {
    if (this._suspended) {
      return;
    }

    if (!this.isDestroyed) {
      this.browser.removeWebContentsIndex(this.webContentsId);
      this.webContents.stop();
    }

    this._loadInterruptedOnSuspend = this._loading;
    this._loading = false;
    this.disposeTransientState();

    // With remote debugging enabled, keep the WebContents alive so the tab stays
    // visible to an AI agent over CDP (with its real URL) and can be inspected
    // without being woken first.
    if (!isRemoteDebuggingEnabled()) {
      this.closeWebContents();
      this._eventsRegistered = false;
    } else if (!this.isDestroyed && !this.webContents.isAudioMuted()) {
      this.webContents.setAudioMuted(true);
      this._mutedOnSuspend = true;
    }

    this._suspended = true;
  }

  disposeTransientState() {
    this.stopFindInPage();
    this.clearFailLoad();
    this.clearSafeBrowsingWarning();

    const certificateError = this._certificateError;
    this.cleanCertificateError();
    certificateError?.callback(false);

    this.cancelPendingRequests();
  }

  markAsClosed() {
    this._closedAt = Date.now();
  }

  updateLastAccessed() {
    this._lastAccessed = Date.now();
  }

  get lastAccessed(): number {
    return this._lastAccessed;
  }

  get findInPage(): FindInPage | null {
    return this._findInPage;
  }

  startFindInPage() {
    if (this._findInPage) {
      this._findInPage.focus();
      this.browser.eventsChannel.emit('tab:find-in-page-got-focus', this._findInPage);
      scopeLog.debug('Find in page got focus');
      return;
    }

    this._findInPage = new FindInPage(this.browser.eventsChannel, this);
    this.browser.eventsChannel.emit(
      'tab:find-in-page-visibility-did-change',
      this,
      true,
      this._findInPage,
    );
  }

  stopFindInPage() {
    if (!this._findInPage) {
      return;
    }

    const view = this._findInPage;
    this._findInPage.closeWebContents();
    this._findInPage = null;
    this.browser.eventsChannel.emit('tab:find-in-page-visibility-did-change', this, false, view);
  }

  saveHistory() {
    history.save(this);
  }

  setFailLoad(code: number, description: string, url: string) {
    this.setLoading(false);

    if (this._failLoad) {
      return;
    }

    this._failLoad = new FailLoad(this, code, description, url);

    this.browser.eventsChannel.emit('tab:fail-load-did-change', this, true, this._failLoad);
  }

  get failLoad(): FailLoad | null {
    return this._failLoad;
  }

  clearFailLoad() {
    if (!this._failLoad) {
      return;
    }

    const view = this._failLoad;
    this._failLoad = null;
    this.browser.eventsChannel.emit('tab:fail-load-did-change', this, false, view);
  }

  setBasicAuthCallback(callback: TBasicAuthCallback | null) {
    this._basicAuthCallback = callback;
  }

  get basicAuthCallback(): TBasicAuthCallback | null {
    return this._basicAuthCallback;
  }

  setClientCertificates(data: [Certificate[], TCertificateCallback] | null) {
    this._clientCertificatesAndCallback = data;
  }

  get clientCertificates(): [Certificate[], TCertificateCallback] | null {
    return this._clientCertificatesAndCallback;
  }

  get safe(): boolean {
    if (this.isInternal) return true;
    if (this._certificateError) return false;
    return isSecurePageUrl(this._url) && !this._untrustedCertificateHosts.has(hostOf(this._url));
  }

  setCertificateError(url: string, error: string, callback: (isTrusted: boolean) => void) {
    if (this._certificateError) {
      return;
    }

    this._certificateError = new CertificateError(this, url, error, callback);
    this.browser.eventsChannel.emit('tab:certificate-error-did-change', this, true);
  }

  get certificateError(): CertificateError | null {
    return this._certificateError;
  }

  trustCertificateError() {
    const certificateError = this._certificateError;
    if (!certificateError) {
      return;
    }

    this._untrustedCertificateHosts.add(hostOf(certificateError.url));
    certificateError.callback(true);
    this.cleanCertificateError();
  }

  cleanCertificateError() {
    if (!this._certificateError) {
      return;
    }

    this._certificateError = null;
    this.browser.eventsChannel.emit('tab:certificate-error-did-change', this, false);
  }

  guardNavigation(url: string): boolean {
    if (this.isInternal) {
      return false;
    }

    const threat = safeBrowsing.check(url);
    if (!threat) {
      return false;
    }

    scopeLog.warn(`Blocked navigation of Tab ${this.id} to ${url}: ${threat}`);

    if (this.isTabPreview) {
      const parent = this._parent;
      setImmediate(() => {
        if (parent) {
          this.browser.closeTabPreview(parent.id);
        }
        this.browser.openURL(url, { selectTab: true });
      });
      return true;
    }

    this.clearSafeBrowsingWarning();
    this._safeBrowsingWarning = new SafeBrowsingWarning(this, url, threat);
    this.browser.eventsChannel.emit('tab:safe-browsing-warning-did-change', this, true);
    return true;
  }

  get safeBrowsingWarning(): SafeBrowsingWarning | null {
    return this._safeBrowsingWarning;
  }

  clearSafeBrowsingWarning() {
    if (!this._safeBrowsingWarning) {
      return;
    }

    this._safeBrowsingWarning = null;
    this.browser.eventsChannel.emit('tab:safe-browsing-warning-did-change', this, false);
  }

  addPermissionRequest(data: TPermissionRequest) {
    this._permissionRequests.push(data);
  }

  resolvePermissionRequest() {
    this._permissionRequests.shift();
  }

  cancelPendingRequests() {
    this._basicAuthCallback?.();
    this._basicAuthCallback = null;

    this._clientCertificatesAndCallback?.[1](null as unknown as Certificate);
    this._clientCertificatesAndCallback = null;

    for (const [, , , callback] of this._permissionRequests.splice(0)) {
      callback(false);
    }
  }

  get requestPermission(): TPermissionRequest | null {
    return this._permissionRequests[0] || null;
  }

  get parentTab(): Tab | null {
    return this._parent;
  }

  setTabPreview(previewTab: TabPreview | null) {
    if (this._preview === previewTab) {
      return;
    }

    this._preview = previewTab;
  }

  get tabPreview(): TabPreview | null {
    return this._preview;
  }

  get isTabPreview(): boolean {
    return this._isTabPreview;
  }

  setIsTabPreview(value: boolean) {
    this._isTabPreview = value;
  }

  clearParent() {
    this._parent = null;
  }

  toggleMute() {
    const muted = this.isMuted;
    this.webContents.setAudioMuted(!muted);
    this.browser.eventsChannel.emit('tab:audio-mute-did-change', this);
  }

  get isMuted(): boolean {
    if (this.isDestroyed) {
      return false;
    }
    return this.webContents.audioMuted;
  }

  get eventsRegistered(): boolean {
    return this._eventsRegistered;
  }

  set eventsRegistered(value: boolean) {
    this._eventsRegistered = value;
  }

  setZoom(type: 'in' | 'out' | 'reset') {
    switch (type) {
      case 'in':
        this._zoomStep = Math.min(this._zoomStep + 1, Tab.MAX_ZOOM_STEP);
        break;
      case 'out':
        this._zoomStep = Math.max(this._zoomStep - 1, Tab.MIN_ZOOM_STEP);
        break;
      case 'reset':
        this._zoomStep = 0;
        break;
    }
    this.webContents.setZoomFactor((100 + this._zoomStep * 10) / 100);
  }

  getZoomFactor(): number {
    return this.webContents.getZoomFactor();
  }

  get closedAt(): number | null {
    return this._closedAt;
  }

  get isClosed(): boolean {
    return this._closedAt !== null;
  }

  get openTabsAsChild(): boolean {
    return this._openTabsAsChild;
  }

  setOpenTabsAsChild(value: boolean) {
    this._openTabsAsChild = value;
  }

  get isExtension(): boolean {
    return this.webContents?.getURL().startsWith('chrome-extension://');
  }

  get isInternal(): boolean {
    return this.partition.id === partitions.internal.id;
  }
}
