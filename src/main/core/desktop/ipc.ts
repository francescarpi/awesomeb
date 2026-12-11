import { Browser, Window } from '@/core';
import { createHandler, modalChecker, viewChecker, windowChecker } from '@/utils';
import { TDesktopId, ITheme, IDesktopLockData } from '~/types';

const FAILED_PASSWORD_DELAY = 500;

function delayFailedPassword() {
  return new Promise((resolve) => setTimeout(resolve, FAILED_PASSWORD_DELAY));
}

const lockViewChecker = viewChecker.bind(null, ['desktop-lock']);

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
    [windowChecker, lockViewChecker],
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
    [windowChecker, lockViewChecker],
    async ({ win, password }) => {
      if (typeof password === 'string' && win.unlockSelectedDesktop(password)) {
        return true;
      }
      await delayFailedPassword();
      return false;
    },
    { logArgs: false },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window }>(
    'desktops:leave-locked',
    'on',
    browser,
    [windowChecker, lockViewChecker],
    async ({ win }) => {
      win.leaveLockedDesktop();
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window; desktopId: TDesktopId; password: string }>(
    'desktops:set-password',
    'handle',
    browser,
    [windowChecker, modalChecker],
    async ({ win, desktopId, password }) => {
      if (typeof password !== 'string') {
        return false;
      }
      return win.setDesktopPassword(Number(desktopId), password);
    },
    { logArgs: false },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window; desktopId: TDesktopId; password: string }>(
    'desktops:remove-password',
    'handle',
    browser,
    [windowChecker, modalChecker],
    async ({ win, desktopId, password }) => {
      if (typeof password === 'string' && win.removeDesktopPassword(Number(desktopId), password)) {
        return true;
      }
      await delayFailedPassword();
      return false;
    },
    { logArgs: false },
  );
}
