import {
  Browser,
  Window,
  Desktop,
  Tab,
  partitions,
  config,
  type IMediaSessionState,
  FindInPage,
} from '@/core';
import { TabSwitcher, TabMarks, DesktopLock, type UIView } from '@/ui';
import { UIContextualModal } from '@/ui/modal/models';
import log from 'electron-log';
import { INTERNAL_PROTOCOL } from '~/constants';
import type { TFindInPageId, IMediaSession, IAppUpdaterInfo, IDesConTab } from '~/types';

const scopeLog = log.scope('BrowserRendererEmmiter');

export class BrowserToRenderer {
  constructor(private readonly _browser: Browser) {}

  refreshDesktops(window: Window) {
    const desktops = this._browser.renderer.desktops(window);
    window.sendMessage('desktops:refresh-visible', desktops);
    this.refreshDesktopLock(window);
    scopeLog.info('Desktops refreshed in renderer');
  }

  refreshDesktopLock(window: Window) {
    const view = window.getView<DesktopLock>('desktop-lock');
    if (!view || !view.visible) return;
    view.send('desktop-lock:refresh', this._browser.renderer.desktopLock(window));
  }

  refreshSelectedDesktop(window: Window) {
    const desktop = window.selectedDesktop;
    window.sendMessage('desktops:refresh-selected', desktop.id);
  }

  refreshThemes(window: Window, desktop: Desktop) {
    window.sendMessage('desktop:theme-refresh', this._browser.renderer.theme(desktop));
  }

  refreshTabContainers(window: Window) {
    const tabContainers = this._browser.renderer.tabContainers(window);
    window.sendMessage('tabs:refresh', tabContainers);
  }

  refreshOneTab(window: Window, desktop: Desktop, tab: Tab) {
    if (window.isDesktopLocked(desktop)) {
      return;
    }

    const selectedTabContainer = desktop.selectedTabContainer;
    window.sendMessage(
      'tabs:refresh-one',
      this._browser.renderer.tab(window, desktop, selectedTabContainer, tab),
    );
  }

  refreshURLBar(window: Window, tabData: IDesConTab | null) {
    const visibleTabData = tabData && window.isDesktopLocked(tabData.desktop) ? null : tabData;
    window.sendMessage('urlbar:refresh', this._browser.renderer.urlBarData(visibleTabData));
  }

  refreshFloatingTab(window: Window) {
    const view = window.getView<UIView>('floating-tab');
    if (!view || view.isDestroyed) return;
    view.send('floating-tab:refresh', this._browser.renderer.floatingTabData(window));
  }

  refreshFloatingTabOf(tab: Tab) {
    for (const window of this._browser.windows) {
      if (window.isFloatingTab(tab.id)) {
        this.refreshFloatingTab(window);
      }
    }
  }

  refreshTabFindInPageResult(tab: Tab, requestId: TFindInPageId) {
    if (!tab.findInPage) {
      scopeLog.error('Trying to refresh find in page result for a tab that does not have it');
      return;
    }

    tab.findInPage.send(
      'tabs:refresh-find-in-page',
      this._browser.renderer.findInPageResult(tab, requestId),
    );
  }

  notifiesToFindInPageHasFocus(findInPageView: FindInPage) {
    findInPageView.send('tab:find-in-page-has-focus');
  }

  refreshDownloads() {
    const data = this._browser.renderer.downloads();
    for (const window of this._browser.windows) {
      window.sendMessage('downloads:refresh', data);

      const contextualModal = window.getView<UIContextualModal>('contextual-modal');
      if (contextualModal) {
        contextualModal.send('downloads:refresh', data);
      }

      // ...and to all "downloads" pages
      for (const page of window.views) {
        const pageURL = page.webContents.getURL();
        if (pageURL.startsWith(`${INTERNAL_PROTOCOL}://downloads`)) {
          page.send('downloads:refresh', data);
        }
      }
    }
  }

  refreshDownloadCompleted() {
    for (const window of this._browser.windows) {
      window.sendMessage('downloads:completed');
    }
  }

  refreshTabSwitcher(window: Window) {
    // No-op when the switcher view is missing or hidden: a hidden re-render
    // would trigger the renderer's full list re-render + per-tab favicon IPC
    // round-trips for an invisible view. The showTabSwitcher override in the
    // core Window refreshes it exactly on the hidden→visible transition.
    const tabSwitcher = window.getView<TabSwitcher>('tab-switcher');
    if (!tabSwitcher || !tabSwitcher.visible) return;
    tabSwitcher.send('tabswitcher:refresh', this._browser.renderer.tabSwitcherData(window));
  }

  refreshLayoutData(window: Window, options?: { animated?: boolean }) {
    const data = this._browser.renderer.layoutData(window, options);
    window.sendMessage('window:refresh-layout-data', data);
  }

  refreshExtensions(window: Window) {
    const selectedTab = window.selectedTab;
    if (!selectedTab) {
      window.sendMessage('extensions:on-refresh', []);
      return;
    }

    if (selectedTab.tab.partition.id === partitions.internal.id) {
      window.sendMessage('extensions:on-refresh', []);
      return;
    }

    const { active, chrome } = this._browser.extensions;
    window.sendMessage(
      'extensions:on-refresh',
      active.map((extension) => ({
        ...extension,
        badge: chrome.action.badge(extension.id, selectedTab.tab.id),
      })),
    );
  }

  refreshBookmarks() {
    const pageUrl = `${INTERNAL_PROTOCOL}://bookmarks/`;
    for (const { tab } of this._browser.tabs) {
      if (tab.isInternal && !tab.isDestroyed && tab.url?.startsWith(pageUrl)) {
        tab.webContents.send('bookmarks:did-change');
      }
    }
  }

  refreshBookmarksBar() {
    if (!config.getProperty('bookmarksBarVisible')) return;

    const items = this._browser.renderer.bookmarksBar();
    for (const window of this._browser.windows) {
      window.sendMessage('bookmarks:refresh-bar', items);
    }
  }

  refreshConfig() {
    for (const window of this._browser.windows) {
      window.sendMessage('config:refresh', config.config);

      const tabSwitcher = window.getView<TabSwitcher>('tab-switcher')!;
      tabSwitcher.webContents.send('config:refresh', config.config);

      const tabMarks = window.getView<TabMarks>('tab-marks')!;
      tabMarks.webContents.send('config:refresh', config.config);
    }
  }

  mediaSessionData(session: IMediaSessionState): IMediaSession {
    if (!session.data) {
      throw new Error('Trying to get media session data for a session that has no data');
    }

    return {
      tabId: session.tabId,
      favicon: session.favicon,
      startedAt: session.startedAt,
      playbackState: session.data.playbackState,
      title: session.data.title,
      artist: session.data.artist,
      album: session.data.album,
      muted: session.wc.isAudioMuted(),
    };
  }

  refreshMediaSession(win: Window) {
    win.sendMessage('media:call-update', this._browser.renderer.call(win));

    const selectedTab = win.selectedTab;
    const session = this._browser.mediaManager.lastSession;
    const owner = session ? this._browser.getTab(session.tabId) : null;
    if (
      !session ||
      !session.data ||
      (selectedTab && selectedTab.tab.id === session.tabId) ||
      (owner && owner.window.isDesktopLocked(owner.desktop))
    ) {
      win.sendMessage('media:session-update', null);
      return;
    }
    win.sendMessage('media:session-update', this.mediaSessionData(session));
  }

  refreshVersionAvailable(win: Window, data: IAppUpdaterInfo) {
    win.sendMessage('appupdater:version-available', data);
  }

  broadcast(channel: string, ...args: unknown[]) {
    for (const window of this._browser.windows) {
      window.sendMessage(channel, ...args);
    }
  }

  refreshSidebarDrag(window: Window, dragable: boolean) {
    window.sendMessage('sidebar:change-drag', dragable);
  }
}
