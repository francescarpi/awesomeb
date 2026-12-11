import { Browser, Window } from '@/core';
import { createHandler, windowChecker } from '@/utils';
import { TDesktopId, ITheme, IDesktopLockData } from '~/types';

const FAILED_UNLOCK_DELAY = 500;

export function setupDesktopIPC(browser: Browser) {
  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window; desktopId: TDesktopId }>(
    'desktops:select',
    'on',
    browser,
    [windowChecker],
    async ({ win, desktopId }) => {
      win.selectDesktop(desktopId);
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window }>(
    'desktops:get-theme',
    'handle',
    browser,
    [windowChecker],
    async ({ win }) => {
      const result: ITheme = browser.renderer.theme(win.selectedDesktop);
      return result;
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window }>(
    'desktops:all',
    'handle',
    browser,
    [windowChecker],
    async ({ win }) => {
      return browser.renderer.desktops(win);
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window; desktopId: TDesktopId; targetDesktopId: TDesktopId }>(
    'desktops:swap',
    'on',
    browser,
    [windowChecker],
    async ({ win, desktopId, targetDesktopId }) => {
      win.swapDesktops(desktopId, targetDesktopId);
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window }>(
    'desktops:get-lock-data',
    'handle',
    browser,
    [windowChecker],
    async ({ win }) => {
      const result: IDesktopLockData = browser.renderer.desktopLock(win);
      return result;
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window; password: string }>(
    'desktops:unlock',
    'handle',
    browser,
    [windowChecker],
    async ({ win, password }) => {
      if (typeof password === 'string' && win.unlockSelectedDesktop(password)) {
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, FAILED_UNLOCK_DELAY));
      return false;
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window }>(
    'desktops:leave-locked',
    'on',
    browser,
    [windowChecker],
    async ({ win }) => {
      win.leaveLockedDesktop();
    },
  );
}
