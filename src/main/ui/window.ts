import { ISOLATED_WEB_PREFERENCES } from '@/renderer-security';
import { BrowserWindow, WebContents, app, Rectangle } from 'electron';
import { UIModalManager } from './modal';
import { loadPage, openDevTools } from './helpers';
import EventEmitter from 'events';
import { config, partitions, Window } from '@/core';
import { UIView } from './view';
import { TViewId } from './types';
import { TabSwitcher, TabMarks, DesktopLock } from './views';
import log from 'electron-log';
import type { TWindowId } from '~/types';
import {
  BOOKMARKS_BAR_HEIGHT,
  LAYOUT_MARGIN,
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MAX_WIDTH_RATIO,
  SIDEBAR_MIN_WIDTH,
  URLBAR_HEIGHT,
} from '~/constants';

const scopeLog = log.scope('UIWindow');

export class UIWindow {
  public readonly bw: BrowserWindow;
  private readonly _modalManager: UIModalManager;
  private readonly _views: Map<TViewId, UIView> = new Map();
  private _sidebarCollapsed = false;
  private _sidebarWidth = SIDEBAR_DEFAULT_WIDTH;
  private _areaMaximized = false;
  private _fullScreen = false;
  private _reducedMotion = false;

  constructor(
    public readonly winId: TWindowId,
    public readonly eventsChannel: EventEmitter,
    bounds?: Rectangle,
    sidebar?: { width?: number; collapsed?: boolean },
  ) {
    if (sidebar?.width !== undefined) {
      this._sidebarWidth = Math.max(SIDEBAR_MIN_WIDTH, Math.round(sidebar.width));
    }
    this._sidebarCollapsed = !!sidebar?.collapsed;

    const windowBounds = bounds || {
      width: 1200,
      height: 800,
    };

    this.bw = new BrowserWindow({
      ...windowBounds,
      title: app.name,
      minWidth: 900,
      minHeight: 800,
      frame: false,
      visualEffectState: 'followWindow',
      transparent: false,
      resizable: true,
      backgroundMaterial: 'none',
      backgroundColor: process.platform === 'darwin' ? '#00000000' : '#000000',
      focusable: true,
      vibrancy: 'fullscreen-ui',
      roundedCorners: true,
      show: false,
      webPreferences: {
        ...ISOLATED_WEB_PREFERENCES,
        session: partitions.internal.ses,
      },
    });

    loadPage(this.bw.webContents, 'window', {
      winId: winId.toString(),
      sidebarCollapsed: this._sidebarCollapsed.toString(),
      areaMaximized: this._areaMaximized.toString(),
    });

    this._modalManager = new UIModalManager(this);

    openDevTools(this.webContents, 'window');

    this.buildLayout();
  }

  private buildLayout() {
    this.addView(new TabSwitcher(this.winId));
    this.addView(new TabMarks(this.winId));
    this.addView(new DesktopLock(this.winId));
  }

  /**
   * Adds a view to the window. The view will be rendered on top of the main content.
   * @param view The view to add.
   * @param props Optional properties for the view, such as zIndex. 0 by default, higher values will be rendered on top of lower values.
   */
  addView(view: UIView) {
    this._views.set(view.viewId, view);
    this.bw.contentView.addChildView(view.webContentsView);
  }

  moveViewToTop(id: TViewId) {
    const view = this._views.get(id);
    if (!view) {
      return;
    }

    this.bw.contentView.removeChildView(view.webContentsView);
    this.bw.contentView.addChildView(view.webContentsView);
  }

  viewIndex(id: TViewId): number {
    const view = this._views.get(id);
    if (!view || this.bw.isDestroyed()) {
      return -1;
    }

    return this.bw.contentView.children.indexOf(view.webContentsView);
  }

  moveViewAbove(id: TViewId, anchorId: TViewId) {
    const view = this._views.get(id);
    const anchor = this._views.get(anchorId);
    if (!view || !anchor || view === anchor) {
      return;
    }

    this.bw.contentView.removeChildView(view.webContentsView);
    const index = this.bw.contentView.children.indexOf(anchor.webContentsView);
    this.bw.contentView.addChildView(view.webContentsView, index + 1);
  }

  moveViewToBottom(id: TViewId) {
    const view = this._views.get(id);
    if (!view) {
      return;
    }

    this.bw.contentView.removeChildView(view.webContentsView);
    this.bw.contentView.addChildView(view.webContentsView, 0);
  }

  removeView(id: TViewId, close = true) {
    const view = this._views.get(id);
    if (!view) {
      scopeLog.error(`View with id ${id} not found in window ${this.winId}`);
      return;
    }

    if (close) {
      view.webContentsView.webContents.close();
    }

    if (!this.bw.isDestroyed()) {
      this.bw.contentView.removeChildView(view.webContentsView);
    }

    this._views.delete(id);
  }

  hasView(id: TViewId): boolean {
    return this._views.has(id);
  }

  getView<T>(id: TViewId): T | null {
    return (this._views.get(id) as T) || null;
  }

  get views(): UIView[] {
    return Array.from(this._views.values());
  }

  get webContentsId(): number {
    return this.webContents.id;
  }

  get webContents(): WebContents {
    return this.bw.webContents;
  }

  focus() {
    if (this.isDestroyed) {
      return;
    }

    if (process.platform === 'darwin') {
      app.focus({ steal: true });
    }

    if (this.bw.isMinimized()) {
      this.bw.restore();
    }

    this.bw.focus();
  }

  show() {
    this.bw.show();
  }

  get modal(): UIModalManager {
    return this._modalManager;
  }

  get isDestroyed(): boolean {
    return this.bw.isDestroyed();
  }

  get bounds(): Rectangle {
    if (this.isDestroyed) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    return this.bw.getBounds();
  }

  toggleSidebar(window: Window) {
    this._sidebarCollapsed = !this._sidebarCollapsed;

    this.eventsChannel.emit('window:layout-did-change', window, {
      animate: !this._reducedMotion,
    });
  }

  get tabsArea(): Rectangle {
    const bounds = this.bounds;

    if (this._areaMaximized) {
      return {
        x: LAYOUT_MARGIN,
        y: LAYOUT_MARGIN,
        width: bounds.width - LAYOUT_MARGIN * 2,
        height: bounds.height - LAYOUT_MARGIN * 2,
      };
    }

    const x = LAYOUT_MARGIN + this.sidebarWidth;
    const bookmarksBarHeight = this.bookmarksBarVisible ? BOOKMARKS_BAR_HEIGHT + LAYOUT_MARGIN : 0;
    const y = LAYOUT_MARGIN + URLBAR_HEIGHT + LAYOUT_MARGIN + bookmarksBarHeight;
    return {
      x,
      y,
      width: bounds.width - x - LAYOUT_MARGIN,
      height: bounds.height - y - LAYOUT_MARGIN,
    };
  }

  get bookmarksBarVisible(): boolean {
    return config.getProperty('bookmarksBarVisible') && !this._areaMaximized;
  }

  get sidebarCollapsed(): boolean {
    return this._sidebarCollapsed;
  }

  get sidebarWidth(): number {
    if (this._sidebarCollapsed) {
      return SIDEBAR_COLLAPSED_WIDTH;
    }
    return this.expandedSidebarWidth;
  }

  get expandedSidebarWidth(): number {
    return this.clampSidebarWidth(this._sidebarWidth);
  }

  get preferredSidebarWidth(): number {
    return this._sidebarWidth;
  }

  get maxSidebarWidth(): number {
    const relative = Math.floor(this.bounds.width * SIDEBAR_MAX_WIDTH_RATIO);
    return Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, relative));
  }

  private clampSidebarWidth(width: number): number {
    return Math.min(this.maxSidebarWidth, Math.max(SIDEBAR_MIN_WIDTH, Math.round(width)));
  }

  resizeSidebar(window: Window, width: number) {
    if (this._areaMaximized || this._sidebarCollapsed || !Number.isFinite(width)) {
      return;
    }

    const next = this.clampSidebarWidth(width);
    const previous = this.sidebarWidth;
    this._sidebarWidth = next;

    if (next === previous) {
      return;
    }

    this.eventsChannel.emit('window:layout-did-change', window, { animate: false });
  }

  resetSidebarWidth(window: Window) {
    this.resizeSidebar(window, SIDEBAR_DEFAULT_WIDTH);
  }

  toggleMaximizeArea(window: Window) {
    this._areaMaximized = !this._areaMaximized;
    this._sidebarCollapsed = this._areaMaximized;

    this.eventsChannel.emit('window:layout-did-change', window, {
      animate: !this._reducedMotion,
    });
  }

  /**
   * Mirrors the renderer's `prefers-reduced-motion` media query. When true, the
   * layout transitions are applied instantly instead of being animated.
   */
  get reducedMotion(): boolean {
    return this._reducedMotion;
  }

  set reducedMotion(reduced: boolean) {
    this._reducedMotion = reduced;
  }

  get areaMaximized(): boolean {
    return this._areaMaximized;
  }

  setFullScreen(fullScreen: boolean) {
    if (this._fullScreen === fullScreen) {
      return;
    }
    this._fullScreen = fullScreen;
  }

  get fullScreen(): boolean {
    return this._fullScreen;
  }

  showTabSwitcher() {
    const view = this.getView<TabSwitcher>('tab-switcher')!;

    // move to top
    this.bw.contentView.removeChildView(view.webContentsView);
    this.bw.contentView.addChildView(view.webContentsView);

    view.setVisible(true);
    view.focus();
  }

  get isTabSwitcherVisible(): boolean {
    const view = this.getView<TabSwitcher>('tab-switcher')!;
    return view.visible;
  }

  hideTabSwitcher() {
    const view = this.getView<TabSwitcher>('tab-switcher')!;
    view.setVisible(false);
  }

  showTabMarks() {
    const view = this.getView<TabMarks>('tab-marks')!;

    // move to top
    this.bw.contentView.removeChildView(view.webContentsView);
    this.bw.contentView.addChildView(view.webContentsView);

    view.send('tabmarks:change-visibility', true);
    view.setVisible(true);
    view.focus();
  }

  hideTabMarks() {
    const view = this.getView<TabMarks>('tab-marks')!;
    view.send('tabmarks:change-visibility', false);
    view.setVisible(false);
  }

  get isTabMarksVisible(): boolean {
    const view = this.getView<TabMarks>('tab-marks')!;
    return view.visible;
  }

  sendMessage(channel: string, ...args: any[]) {
    if (!this.isDestroyed) {
      this.webContents.send(channel, ...args);
    }
  }
}
