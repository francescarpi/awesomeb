import { Browser, Window } from '@/core';
import type { TSplitDividerId } from '~/types';
import { createHandler, windowChecker } from '@/utils';

export function setupWindowIPC(browser: Browser) {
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
