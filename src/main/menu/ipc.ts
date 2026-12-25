import type { Menu } from 'electron';
import { Browser, Window } from '@/core';
import { createHandler, windowChecker } from '@/utils';
import { TMenuType, TDesktopId, TTabId } from '~/types';
import log from 'electron-log';
import { desktopMenu } from './desktop';
import { mainMenu } from './main';
import { tabMenu } from './tab';
import { splitMenu } from './split';

const scopeLog = log.scope('MenuIPC');

function popup(win: Window, menu: Menu) {
  win.sidebarPeek.hold('menu');
  menu.popup({ window: win.bw, callback: () => win.sidebarPeek.release('menu') });
}

export function setupMenuIPC(browser: Browser) {
  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window; type: TMenuType; params?: Record<string, unknown> }>(
    'menu:context-menu',
    'on',
    browser,
    [windowChecker],
    async ({ win, type, params }) => {
      win.hideTooltip();

      switch (type) {
        case 'desktop': {
          if (!params || !params['desktopId']) {
            scopeLog.warn(`Missing desktopId in params for desktop menu on window ${win.id}`);
            return;
          }
          const desktop = win.selectDesktop(params['desktopId'] as TDesktopId);
          if (!desktop) {
            scopeLog.warn(`Desktop with ID ${params['desktopId']} not found for window ${win.id}`);
            return;
          }

          const menu = desktopMenu(browser, win, desktop);
          popup(win, menu);
          break;
        }
        case 'main': {
          const menu = await mainMenu(browser, true);
          popup(win, menu);
          break;
        }
        case 'tab': {
          const tab = browser.getTab(params?.tabId as TTabId);
          if (!tab) {
            scopeLog.warn(`Tab with ID ${params?.tabId} not found for window ${win.id}`);
            return;
          }
          const menu = tabMenu(browser, tab);
          popup(win, menu);
          break;
        }
        case 'split': {
          const tabContainer = browser.selectedTab?.tabContainer;
          if (!tabContainer) {
            scopeLog.warn(
              `No selected tab or tab container found for window ${win.id} when opening split menu`,
            );
            return;
          }
          const menu = splitMenu(browser, win, tabContainer);
          popup(win, menu);
          break;
        }
      }
    },
  );
}
