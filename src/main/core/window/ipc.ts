import { Browser, Window } from '@/core';
import type { TFloatingTabAction, TSplitDividerId } from '~/types';
import type { IpcMainInvokeEvent, Rectangle } from 'electron';
import { FLOATING_TAB_VIEW_ID } from './floating-tab';
import type { UIView } from '@/ui';
import { createHandler, viewChecker, windowChecker } from '@/utils';
import { SIDEBAR_PEEK_VIEW_ID } from './sidebar-peek';

function isFloatingTabSender(win: Window, event: IpcMainInvokeEvent): boolean {
  const view = win.getView<UIView>(FLOATING_TAB_VIEW_ID);
  return !!view && !view.isDestroyed && view.webContentsId === event.sender.id;
}

export function setupWindowIPC(browser: Browser) {
  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window; event: IpcMainInvokeEvent }>(
    'floating-tab:get',
    'handle',
    browser,
    [windowChecker],
    async ({ win, event }) => {
      if (!isFloatingTabSender(win, event)) {
        return null;
      }
      return browser.renderer.floatingTabData(win);
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window; event: IpcMainInvokeEvent; bounds: Rectangle }>(
    'floating-tab:set-bounds',
    'handle',
    browser,
    [windowChecker],
    async ({ win, event, bounds }) => {
      if (!isFloatingTabSender(win, event) || !bounds) {
        return null;
      }
      return win.setFloatingBounds({
        x: Number(bounds.x),
        y: Number(bounds.y),
        width: Number(bounds.width),
        height: Number(bounds.height),
      });
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window; event: IpcMainInvokeEvent; action: TFloatingTabAction }>(
    'floating-tab:action',
    'on',
    browser,
    [windowChecker],
    async ({ win, event, action }) => {
      if (!isFloatingTabSender(win, event)) {
        return;
      }

      const data = win.floatingTab;
      if (!data) {
        return;
      }

      switch (action) {
        case 'select':
          await win.selectTab(data.tab.id);
          data.tab.focus();
          break;
        case 'toggle-collapse':
          win.toggleFloatingTabCollapsed();
          break;
        case 'unmark':
          win.setFloatingTab(null);
          break;
      }
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window }>(
    'window:ready-to-show',
    'on',
    browser,
    [windowChecker],
    async ({ win }) => {
      win.show();
      win.focus();
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window }>(
    'window:get-layout-data',
    'handle',
    browser,
    [windowChecker],
    async ({ win }) => {
      return browser.renderer.layoutData(win);
    },
  );

  //--------------------------------------------------------------------------------------
  // The renderer is the only process that can evaluate the
  // `prefers-reduced-motion` media query, so it relays the result here.
  createHandler<{ win: Window; reduced: boolean }>(
    'window:set-reduced-motion',
    'on',
    browser,
    [windowChecker],
    async ({ win, reduced }) => {
      win.reducedMotion = !!reduced;
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window; width: number }>(
    'window:resize-sidebar',
    'on',
    browser,
    [windowChecker],
    async ({ win, width }) => {
      win.resizeSidebar(win, Number(width));
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window }>(
    'window:reset-sidebar-width',
    'on',
    browser,
    [windowChecker],
    async ({ win }) => {
      win.resetSidebarWidth(win);
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window }>(
    'sidebar-peek:open',
    'on',
    browser,
    [windowChecker],
    async ({ win }) => {
      win.sidebarPeek.open();
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window }>(
    'sidebar-peek:ready',
    'on',
    browser,
    [windowChecker, viewChecker.bind(null, [SIDEBAR_PEEK_VIEW_ID])],
    async ({ win }) => {
      win.sidebarPeek.markReady();
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window; dragging: boolean }>(
    'sidebar-peek:dragging',
    'on',
    browser,
    [windowChecker, viewChecker.bind(null, [SIDEBAR_PEEK_VIEW_ID])],
    async ({ win, dragging }) => {
      if (dragging) {
        win.sidebarPeek.hold('drag');
      } else {
        win.sidebarPeek.release('drag');
      }
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window; divider: TSplitDividerId; size: number }>(
    'window:resize-split',
    'on',
    browser,
    [windowChecker],
    async ({ win, divider, size }) => {
      if (divider !== 'primary' && divider !== 'secondary') {
        return;
      }
      win.visibleSelectedTab?.tabContainer.setSplitSize(divider, Number(size));
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window; divider: TSplitDividerId }>(
    'window:reset-split-size',
    'on',
    browser,
    [windowChecker],
    async ({ win, divider }) => {
      if (divider !== 'primary' && divider !== 'secondary') {
        return;
      }
      win.visibleSelectedTab?.tabContainer.resetSplitSize(divider);
    },
  );
}
