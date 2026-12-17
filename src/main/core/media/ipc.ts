import log from 'electron-log';
import { Browser, type Window } from '@/core';
import { createHandler, tabChecker, windowChecker } from '@/utils';
import type { ICallState, IWinDesConTab, TCallAction, TTabId, TMediaAction } from '~/types';

const scopeLog = log.scope('MediaIPC');

export function setupMediaIPC(browser: Browser) {
  //--------------------------------------------------------------------------------------
  createHandler<{
    tab: IWinDesConTab;
    playbackState: MediaSessionPlaybackState;
    title: string;
    artist: string;
    album: string;
  }>(
    'media:receive-info',
    'on',
    browser,
    [tabChecker],
    async ({ tab, playbackState, title, artist, album }) => {
      browser.mediaManager.updateData(tab.tab.id, { playbackState, title, artist, album });
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window }>(
    'media:get',
    'handle',
    browser,
    [windowChecker],
    async ({ win }) => {
      const session = browser.mediaManager.lastSession;
      if (!session) return null;
      const selectedTab = win.selectedTab;
      if (selectedTab && selectedTab.tab.id === session.tabId) return null;
      return browser.toRenderer.mediaSessionData(session);
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ tabId: TTabId; action: TMediaAction }>(
    'media:action',
    'on',
    browser,
    [windowChecker],
    async ({ tabId, action }) => {
      const session = browser.mediaManager.getSession(tabId);
      if (!session) {
        scopeLog.warn(`No media session found for tab ${tabId}`);
        return;
      }

      const tabData = browser.getTab(tabId);
      if (!tabData) {
        scopeLog.warn(`No tab data found for tab ${tabId}`);
        return;
      }

      if (action === 'toggleMute') {
        tabData.tab.toggleMute();
      } else {
        session.wc.send('media:perform-action', { action });
      }
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ tab: IWinDesConTab; state: ICallState | null }>(
    'media:call-state',
    'on',
    browser,
    [tabChecker],
    async ({ tab, state }) => {
      browser.mediaManager.updateCall(tab.tab.id, state);
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window }>(
    'media:get-call',
    'handle',
    browser,
    [windowChecker],
    async ({ win }) => browser.renderer.call(win),
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ tab: IWinDesConTab; action: TCallAction }>(
    'media:call-action',
    'on',
    browser,
    [windowChecker, tabChecker],
    async ({ tab, action }) => {
      if (!browser.mediaManager.calls.has(tab.tab.id)) {
        scopeLog.warn(`No call found for tab ${tab.tab.id}`);
        return;
      }
      tab.tab.webContents.send('media:perform-call-action', { action });
    },
  );
}
