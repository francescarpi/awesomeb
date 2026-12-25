import { screen, type Rectangle } from 'electron';
import { UIPageView, type IViewBoundsOptions } from '@/ui';
import { config } from '@/core/config';
import { LAYOUT_ANIMATION_DURATION, LAYOUT_MARGIN } from '~/constants';
import type { TWindowId } from '~/types';
import type { Window } from './window';
import { FLOATING_TAB_VIEW_ID } from './floating-tab';

export const SIDEBAR_PEEK_VIEW_ID = 'sidebar-peek';

const CURSOR_POLL_INTERVAL = 100;
const CLOSE_DELAY = 250;
const OPAQUE_BACKGROUND = '#1d232a';

export type TSidebarPeekHold = 'menu' | 'drag';

export class SidebarPeekView extends UIPageView {
  expanded = false;

  constructor(winId: TWindowId) {
    super(SIDEBAR_PEEK_VIEW_ID, {
      query: { winId: winId.toString() },
      visible: false,
      backgroundColor: OPAQUE_BACKGROUND,
    });
  }

  refreshBounds(window: Window, options?: IViewBoundsOptions) {
    const width = this.expanded ? window.expandedSidebarWidth : window.sidebarWidth;
    const target: Rectangle = {
      x: 0,
      y: 0,
      width: width + LAYOUT_MARGIN,
      height: window.bounds.height,
    };
    const current = this.targetBounds;
    if (current.width === target.width && current.height === target.height) {
      return;
    }
    this.setBounds(target, options);
  }
}

export class SidebarPeek {
  private _view: SidebarPeekView | null = null;
  private _ready = false;
  private _requested = false;
  private _open = false;
  private _outsideSince: number | null = null;
  private _pollTimer: ReturnType<typeof setInterval> | undefined;
  private _hideTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly _holds = new Set<TSidebarPeekHold>();

  constructor(private readonly _window: Window) {}

  get enabled(): boolean {
    return config.getProperty('sidebarHoverPeek');
  }

  get isOpen(): boolean {
    return this._open;
  }

  open() {
    if (this._open || !this._canBeOpen || this._window.modal.isOpen) {
      return;
    }

    if (!this._view) {
      this._view = new SidebarPeekView(this._window.id);
      this._window.addView(this._view);
    }

    if (!this._ready) {
      this._requested = true;
      return;
    }

    this._show(this._view);
  }

  markReady() {
    this._ready = true;
    if (!this._requested) {
      return;
    }
    this._requested = false;
    if (this._isCursorInside(this._window.sidebarWidth + LAYOUT_MARGIN)) {
      this.open();
    }
  }

  close(options?: IViewBoundsOptions) {
    this._requested = false;
    const view = this._finish();
    if (!view) {
      return;
    }

    const animate = !!options?.animate && !this._window.reducedMotion;
    view.expanded = false;
    view.refreshBounds(this._window, { animate });
    this._hide(view, animate);
  }

  handOver() {
    this._requested = false;
    const view = this._finish();
    if (view) {
      this._hide(view, !this._window.reducedMotion);
    }
  }

  hold(reason: TSidebarPeekHold) {
    this._holds.add(reason);
  }

  release(reason: TSidebarPeekHold) {
    this._holds.delete(reason);
  }

  onWindowBlur() {
    if (this._holds.size === 0) {
      this.close();
    }
  }

  sync() {
    if (!this._open) {
      return;
    }
    if (!this._canBeOpen) {
      this.close();
      return;
    }
    this._raiseAboveTabs();
  }

  send(channel: string, ...args: unknown[]) {
    if (this._view && !this._view.isDestroyed) {
      this._view.send(channel, ...args);
    }
  }

  private get _canBeOpen(): boolean {
    const window = this._window;
    return (
      this.enabled &&
      !window.isDestroyed &&
      window.sidebarCollapsed &&
      !window.areaMaximized &&
      !window.fullScreen &&
      !window.isSelectedDesktopLocked
    );
  }

  private _show(view: SidebarPeekView) {
    this._clearHideTimer();
    this._window.hideTooltip();
    this._open = true;
    this._outsideSince = null;
    this._holds.clear();

    if (!view.visible) {
      view.expanded = false;
      view.refreshBounds(this._window);
      this._window.moveViewToTop(SIDEBAR_PEEK_VIEW_ID);
      view.setVisible(true);
    }

    view.expanded = true;
    view.refreshBounds(this._window, { animate: !this._window.reducedMotion });
    this._pollTimer = setInterval(() => this._checkCursor(), CURSOR_POLL_INTERVAL);
  }

  private _finish(): SidebarPeekView | null {
    if (!this._open) {
      return null;
    }

    this._open = false;
    clearInterval(this._pollTimer);
    this._pollTimer = undefined;
    this._holds.clear();

    const view = this._view;
    if (!view || view.isDestroyed || this._window.isDestroyed) {
      return null;
    }

    this._window.hideTooltip();
    if (view.webContents.isFocused()) {
      this._window.visibleSelectedTab?.tab.focus();
    }
    return view;
  }

  private _hide(view: SidebarPeekView, delayed: boolean) {
    this._clearHideTimer();
    if (!delayed) {
      view.setVisible(false);
      return;
    }
    this._hideTimer = setTimeout(() => {
      this._hideTimer = undefined;
      if (!view.isDestroyed) {
        view.setVisible(false);
      }
    }, LAYOUT_ANIMATION_DURATION);
  }

  private _clearHideTimer() {
    clearTimeout(this._hideTimer);
    this._hideTimer = undefined;
  }

  private _checkCursor() {
    if (this._window.isDestroyed) {
      this._finish();
      return;
    }

    const held = this._holds.size > 0 || this._window.hasView('contextual-modal');
    if (held || this._isCursorInside(this._window.expandedSidebarWidth + LAYOUT_MARGIN)) {
      this._outsideSince = null;
      return;
    }

    this._outsideSince ??= Date.now();
    if (Date.now() - this._outsideSince >= CLOSE_DELAY) {
      this.close({ animate: true });
    }
  }

  private _isCursorInside(width: number): boolean {
    const cursor = screen.getCursorScreenPoint();
    const { x, y, height } = this._window.bounds;
    return cursor.x >= x && cursor.x < x + width && cursor.y >= y && cursor.y < y + height;
  }

  private _raiseAboveTabs() {
    const window = this._window;
    const peekIndex = window.viewIndex(SIDEBAR_PEEK_VIEW_ID);
    let anchorId: string | null = null;
    let anchorIndex = peekIndex;

    for (const { viewId } of window.views) {
      if (viewId !== FLOATING_TAB_VIEW_ID && !/^tab-\d+#/.test(viewId)) {
        continue;
      }
      const index = window.viewIndex(viewId);
      if (index > anchorIndex) {
        anchorId = viewId;
        anchorIndex = index;
      }
    }

    if (anchorId !== null) {
      window.moveViewAbove(SIDEBAR_PEEK_VIEW_ID, anchorId);
    }
  }
}
