import { TFindInPageId, TTabId, TWindowId, IAppUpdaterInfo, IDesConTab } from '~/types';
import {
  Browser,
  Window,
  Desktop,
  Tab,
  TabContainer,
  notification,
  isViewSourceUrl,
  getTheme,
  FindInPage,
} from '@/core';
import { t } from '~/i18n';
import log from 'electron-log';
import { refreshUrlBarOrTab, refreshTabAttentionState } from './events.herlpers';
import { UIPageView } from '@/ui';
import { Download } from '../downloads/download';
import { quarantineFile } from '../downloads/quarantine';
import { TAB_LIST_MODALS } from '../window/constants';

const scopeLog = log.scope('BrowserEvents');

export function registerBrowserEvents(browser: Browser) {
  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('window:window-focus', async (winId: TWindowId) => {
    scopeLog.info('Window focused event received');
    browser.setActiveWindowId(winId);

    const selectedTabResult = browser.selectedTab;
    if (selectedTabResult && selectedTabResult.window.id === winId) {
      selectedTabResult.tab.focus();
    }

    await browser.refreshMainMenu();
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('window:window-blur', async (_winId: TWindowId) => {
    scopeLog.info('Window blur event received');
    browser.setActiveWindowId(null);
    await browser.refreshMainMenu();
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'window:selected-desktop-did-change',
    async (window: Window, desktop: Desktop) => {
      browser.toRenderer.refreshFloatingTab(window);
      const selectedTab = window.selectedTab?.desktop.id === desktop.id ? window.selectedTab : null;

      browser.toRenderer.refreshDesktops(window);
      browser.toRenderer.refreshSelectedDesktop(window);
      browser.toRenderer.refreshThemes(window, desktop);
      browser.toRenderer.refreshTabContainers(window);
      browser.toRenderer.refreshURLBar(window, selectedTab);
      browser.toRenderer.refreshExtensions(window);
      browser.toRenderer.refreshMediaSession(window);
      browser.toRenderer.refreshTabSwitcher(window);

      window.closeBlockedModal();
      window.renderViews();

      // Important to keep this after renderViews
      browser.toRenderer.refreshLayoutData(window);
      browser.toRenderer.refreshDesktopLock(window);

      browser.refreshMainMenu();
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'window:desktop-lock-did-change',
    async (window: Window, desktop: Desktop) => {
      browser.toRenderer.refreshFloatingTab(window);
      const selectedTab = window.selectedTab?.desktop.id === desktop.id ? window.selectedTab : null;

      browser.toRenderer.refreshTabContainers(window);
      browser.toRenderer.refreshURLBar(window, selectedTab);
      browser.toRenderer.refreshTabSwitcher(window);
      browser.toRenderer.refreshMediaSession(window);

      window.renderViews();

      browser.toRenderer.refreshLayoutData(window);

      selectedTab?.tab.focus();

      browser.refreshMainMenu();
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'desktop:protection-did-change',
    async (window: Window, _desktop: Desktop) => {
      browser.toRenderer.refreshFloatingTab(window);
      browser.toRenderer.refreshDesktops(window);
      browser.toRenderer.refreshTabContainers(window);
      browser.toRenderer.refreshMediaSession(window);
      window.renderViews();
      browser.toRenderer.refreshDesktopLock(window);
      browser.refreshMainMenu();
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('window:desktops-order-did-change', async (window: Window) => {
    browser.toRenderer.refreshFloatingTab(window);
    browser.toRenderer.refreshDesktops(window);
    browser.toRenderer.refreshSelectedDesktop(window);
    browser.toRenderer.refreshTabContainers(window);
    browser.refreshMainMenu();
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'window:desktop-did-create',
    async (window: Window, desktop: Desktop) => {
      const selectedTab = window.selectedTab?.desktop.id === desktop.id ? window.selectedTab : null;

      browser.toRenderer.refreshDesktops(window);
      browser.toRenderer.refreshSelectedDesktop(window);
      browser.toRenderer.refreshThemes(window, desktop);
      browser.toRenderer.refreshTabContainers(window);
      browser.toRenderer.refreshURLBar(window, selectedTab);
      browser.toRenderer.refreshExtensions(window);
      browser.toRenderer.refreshLayoutData(window);

      window.renderViews();
      browser.refreshMainMenu();
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('window:desktop-did-remove', async (window: Window) => {
    browser.toRenderer.refreshFloatingTab(window);
    browser.toRenderer.refreshDesktops(window);
    browser.toRenderer.refreshSelectedDesktop(window);
    browser.toRenderer.refreshTabContainers(window);
    browser.toRenderer.refreshExtensions(window);
    browser.toRenderer.refreshLayoutData(window);

    window.renderViews();
    browser.toRenderer.refreshDesktopLock(window);
    browser.refreshMainMenu();
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'window:desktop-did-relock',
    async (_window: Window, desktop: Desktop) => {
      for (const { tab } of desktop.tabs) {
        tab.cancelPendingRequests();
      }

      for (const win of browser.windows) {
        const page = win.modal.modal?.page;
        if (page && TAB_LIST_MODALS.has(page)) {
          win.modal.close();
        }
      }

      browser.refreshMainMenu();
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('desktop:name-did-change', async (window: Window, _desktop: Desktop) => {
    browser.toRenderer.refreshDesktops(window);
    browser.toRenderer.refreshFloatingTab(window);
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('desktop:theme-did-change', async (window: Window, desktop: Desktop) => {
    if (window.selectedDesktop !== desktop) return;
    browser.toRenderer.refreshThemes(window, desktop);
    browser.toRenderer.refreshDesktopLock(window);
  });

  //--------------------------------------------------------------------------------------
  const closeExtensionPopup = (window: Window) => {
    setImmediate(() => {
      if (!window.bw.isDestroyed()) {
        browser.extensions.closePopup(window);
      }
    });
  };
  browser.eventsChannel.on('window:selected-tab-did-change', closeExtensionPopup);
  browser.eventsChannel.on('window:selected-desktop-did-change', closeExtensionPopup);

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'window:selected-tab-did-change',
    async (window: Window, tabData: IDesConTab) => {
      browser.toRenderer.refreshTabSwitcher(window);
      browser.toRenderer.refreshTabContainers(window);
      browser.toRenderer.refreshURLBar(window, tabData);
      browser.toRenderer.refreshDesktops(window);
      browser.toRenderer.refreshSelectedDesktop(window);
      browser.toRenderer.refreshDesktopLock(window);
      window.closeBlockedModal();
      browser.toRenderer.refreshExtensions(window);
      browser.toRenderer.refreshLayoutData(window);
      browser.toRenderer.refreshMediaSession(window);
      browser.toRenderer.refreshThemes(window, tabData.desktop);

      browser.refreshMainMenu();
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('window:tab-did-resume', async (window: Window, tabData: IDesConTab) => {
    const refreshIfSelected = () => {
      const { selectedTab } = window;
      if (selectedTab?.tab.id === tabData.tab.id) {
        browser.toRenderer.refreshURLBar(window, selectedTab);
      }
    };

    if (isViewSourceUrl(tabData.tab.url) && !tabData.tab.pinnedUrl) {
      tabData.tab.loadURL(tabData.tab.url!).then(refreshIfSelected);
    }

    tabData.tab.loadHistoryOrURL().then(refreshIfSelected);
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('window:tab-did-suspend', async (window: Window) => {
    browser.toRenderer.refreshTabSwitcher(window);
    browser.toRenderer.refreshTabContainers(window);
    browser.toRenderer.refreshURLBar(window, null);
    browser.toRenderer.refreshDesktops(window);
    browser.toRenderer.refreshExtensions(window);
    browser.toRenderer.refreshLayoutData(window);
    browser.refreshMainMenu();
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('tab:loading-did-change', async (tab: Tab) => {
    refreshUrlBarOrTab(browser, tab);
    browser.toRenderer.refreshFloatingTabOf(tab);
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('tab:url-did-change', async (tab: Tab) => {
    refreshUrlBarOrTab(browser, tab);
    browser.toRenderer.refreshFloatingTabOf(tab);
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('tab:title-did-change', async (tab: Tab) => {
    refreshUrlBarOrTab(browser, tab);
    browser.toRenderer.refreshFloatingTabOf(tab);
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('window:tab-did-close', async (window: Window) => {
    browser.toRenderer.refreshTabContainers(window);
    browser.toRenderer.refreshURLBar(window, null);
    browser.toRenderer.refreshDesktops(window);
    browser.toRenderer.refreshExtensions(window);
    browser.toRenderer.refreshLayoutData(window);
    browser.toRenderer.refreshTabSwitcher(window);
    browser.refreshMainMenu();
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('browser:url-opened', async (window: Window) => {
    browser.toRenderer.refreshTabSwitcher(window);
    browser.toRenderer.refreshTabContainers(window);
    browser.toRenderer.refreshURLBar(window, null);
    browser.toRenderer.refreshDesktops(window);
    browser.toRenderer.refreshExtensions(window);
    browser.toRenderer.refreshLayoutData(window);
    browser.refreshMainMenu();
  });

  // A profile change replaces a tab without going through the close/open flow.
  browser.eventsChannel.on('browser:tab-did-replace', async (window: Window) => {
    browser.toRenderer.refreshTabSwitcher(window);
    browser.toRenderer.refreshTabContainers(window);
    browser.toRenderer.refreshURLBar(window, window.selectedTab);
    browser.toRenderer.refreshDesktops(window);
    browser.toRenderer.refreshExtensions(window);
    browser.toRenderer.refreshLayoutData(window);
    browser.refreshMainMenu();
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'tab:find-in-page-visibility-did-change',
    async (tab: Tab, visible: boolean, view: UIPageView) => {
      const result = browser.getTab(tab.id);
      if (!result) {
        scopeLog.warn(`Tab with id ${tab.id} not found for find in page visibility change event`);
        return;
      }

      if (visible) {
        result.window.addView(view);
      } else {
        result.window.removeView(view.viewId);
      }

      result.window.renderViews();

      browser.toRenderer.refreshLayoutData(result.window);
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'tab:fail-load-did-change',
    async (tab: Tab, visible: boolean, view: UIPageView) => {
      const result = browser.getTab(tab.id);
      if (!result) {
        scopeLog.warn(`Tab with id ${tab.id} not found for fail load event`);
        return;
      }

      if (visible) {
        result.window.addView(view);
      } else {
        result.window.removeView(view.viewId);
      }

      result.window.renderViews();
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'tab:find-in-page-result-did-change',
    async (tabId: TTabId, requestId: TFindInPageId) => {
      const result = browser.getTab(tabId);
      if (!result) {
        return;
      }

      browser.toRenderer.refreshTabFindInPageResult(result.tab, requestId);
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'tabcontainer:divider-did-change',
    async (tabContainer: TabContainer) => {
      const tabContainerResult = browser.getTabContainer(tabContainer.id);
      if (!tabContainerResult) {
        return;
      }
      browser.toRenderer.refreshTabContainers(tabContainerResult.window);
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('tab:require-attention-did-change', async (tab: Tab) => {
    refreshTabAttentionState(browser, tab);
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'browser:tab-did-move',
    async (
      tabContainer: TabContainer,
      tab: Tab,
      sourceWindow: Window,
      _sourceDesktop: Desktop,
      _targetWindow: Window,
      targetDesktop: Desktop,
    ) => {
      if (!sourceWindow.pruneFloatingTab()) {
        sourceWindow.renderViews();
        browser.toRenderer.refreshFloatingTab(sourceWindow);
      }

      for (const win of browser.windows) {
        browser.toRenderer.refreshDesktops(win);
        browser.toRenderer.refreshTabContainers(win);
        browser.toRenderer.refreshURLBar(win, { desktop: targetDesktop, tabContainer, tab });
        browser.toRenderer.refreshLayoutData(win);
      }
      await browser.refreshMainMenu();
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('tab:favicon-did-change', async (tab: Tab) => {
    refreshUrlBarOrTab(browser, tab);
    browser.toRenderer.refreshFloatingTabOf(tab);
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('tab:emoji-did-change', async (tab: Tab) => {
    refreshUrlBarOrTab(browser, tab);
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'desktop:tabcontainers-order-did-change',
    async (window: Window, _desktop: Desktop) => {
      browser.toRenderer.refreshTabContainers(window);
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('downloads:updated', async () => {
    browser.toRenderer.refreshDownloads();
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('downloads:completed', async (download: Download) => {
    await quarantineFile(download.savePath);
    browser.toRenderer.refreshDownloadCompleted();
    notification(
      t('notifications:downloadCompleted.title'),
      t('notifications:downloadCompleted.body', { fileName: download.fileName }),
      () => download.open(),
    );
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'window:layout-did-change',
    async (window: Window, options?: { animate?: boolean }) => {
      window.renderViews({ animate: options?.animate });
      browser.toRenderer.refreshLayoutData(window, { animated: !!options?.animate });
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'tab:certificate-error-did-change',
    async (tab: Tab, visible: boolean) => {
      const result = browser.getTab(tab.id);
      if (!result) {
        return;
      }

      if (visible) {
        const certificateErrorView = result.tab.certificateError;
        if (!certificateErrorView) {
          scopeLog.warn(`Certificate error view not found for Tab with id ${tab.id}`);
          return;
        }
        result.window.addView(certificateErrorView);
      } else {
        result.window.removeView(`tab-${tab.id}#certificate-error`);
      }

      result.window.renderViews();
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'tab:safe-browsing-warning-did-change',
    async (tab: Tab, visible: boolean) => {
      const result = browser.getTab(tab.id);
      if (!result) {
        return;
      }

      if (visible) {
        const warningView = result.tab.safeBrowsingWarning;
        if (!warningView) {
          scopeLog.warn(`Safe browsing warning view not found for Tab with id ${tab.id}`);
          return;
        }
        result.window.addView(warningView);
      } else {
        result.window.removeView(`tab-${tab.id}#safe-browsing-warning`);
      }

      result.window.renderViews();
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('window:floating-tab-did-change', async (window: Window) => {
    window.renderViews();
    browser.toRenderer.refreshFloatingTab(window);
    browser.toRenderer.refreshTabContainers(window);
    browser.refreshMainMenu();
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('tabpreview:closed', async (window: Window) => {
    browser.toRenderer.refreshTabContainers(window);
    browser.refreshMainMenu();
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('tabpreview:split', async (window: Window, tabData: IDesConTab) => {
    browser.toRenderer.refreshTabSwitcher(window);
    browser.toRenderer.refreshTabContainers(window);
    browser.toRenderer.refreshLayoutData(window);
    browser.toRenderer.refreshURLBar(window, tabData);
    browser.toRenderer.refreshDesktops(window);
    browser.refreshMainMenu();
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('tabpreview:accepted', async (window: Window, tabData: IDesConTab) => {
    browser.toRenderer.refreshTabSwitcher(window);
    browser.toRenderer.refreshTabContainers(window);
    browser.toRenderer.refreshURLBar(window, tabData);
    browser.toRenderer.refreshDesktops(window);
    browser.refreshMainMenu();
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('tab:audio-mute-did-change', async (tab: Tab) => {
    const result = browser.getTab(tab.id);
    if (!result) {
      return;
    }
    browser.toRenderer.refreshTabContainers(result.window);
    browser.toRenderer.refreshMediaSession(result.window);
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('extensions:enabled-changed', async () => {
    for (const window of browser.windows) {
      browser.toRenderer.refreshExtensions(window);
      for (const desktop of window.desktops) {
        if (desktop.theme.chrome) {
          desktop.updateTheme(getTheme(desktop.theme.name));
        }
      }
    }
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('extensions:icon-updated', async () => {
    for (const window of browser.windows) {
      browser.toRenderer.refreshExtensions(window);
    }
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('tabcontainer:layout-did-change', async () => {
    const selectedTab = browser.selectedTab;
    if (!selectedTab) {
      return;
    }

    selectedTab.window.renderViews();
    browser.toRenderer.refreshLayoutData(selectedTab.window);
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('tabcontainer:tabs-rotated', async () => {
    const selectedTab = browser.selectedTab;
    if (!selectedTab) {
      return;
    }
    selectedTab.window.renderViews();
    browser.toRenderer.refreshTabContainers(selectedTab.window);
    browser.toRenderer.refreshTabSwitcher(selectedTab.window);
    browser.toRenderer.refreshLayoutData(selectedTab.window);
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'tabcontainer:tabs-order-did-change',
    async (tabContainer: TabContainer) => {
      const result = browser.getTabContainer(tabContainer.id);
      if (!result) {
        return;
      }

      result.window.renderViews();
      browser.toRenderer.refreshLayoutData(result.window);
      browser.toRenderer.refreshTabContainers(result.window);
      browser.toRenderer.refreshTabSwitcher(result.window);
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('tabcontainer:did-unsplit', async (win: Window, _desktop: Desktop) => {
    browser.toRenderer.refreshTabContainers(win);
    browser.toRenderer.refreshTabSwitcher(win);
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on(
    'tabcontainer:split-size-did-change',
    async (tabContainer: TabContainer) => {
      const result = browser.getTabContainer(tabContainer.id);
      if (!result) {
        return;
      }
      result.window.renderViews();
      browser.toRenderer.refreshLayoutData(result.window);
    },
  );

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('tabcontainer:children-collapsed-did-change', async () => {
    const desktop = browser.selectedDesktop;
    if (!desktop) {
      return;
    }
    browser.toRenderer.refreshTabContainers(desktop.window);
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('window:window-did-resize', async (win: Window) => {
    win.renderViews();
    browser.toRenderer.refreshFloatingTab(win);
    browser.toRenderer.refreshLayoutData(win);
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('media:session-updated', async () => {
    for (const win of browser.windows) {
      browser.toRenderer.refreshMediaSession(win);
    }
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('appupdater:version-available', async (data: IAppUpdaterInfo) => {
    for (const win of browser.windows) {
      browser.toRenderer.refreshVersionAvailable(win, data);
    }
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('bookmarks:bookmarks-did-change', (payload) => {
    browser.toRenderer.refreshBookmarks();
    browser.toRenderer.refreshBookmarksBar();
    try {
      browser.extensions.notifyBookmarksChanged(payload);
    } catch (err) {
      scopeLog.warn('Failed to notify extensions of bookmarks change:', err);
    }
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('window:contextual-menu-opened', (win: Window) => {
    browser.toRenderer.refreshSidebarDrag(win, false);
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('window:contextual-menu-closed', (win: Window) => {
    browser.toRenderer.refreshSidebarDrag(win, true);
  });

  //--------------------------------------------------------------------------------------
  browser.eventsChannel.on('tab:find-in-page-got-focus', (findInPageView: FindInPage) => {
    browser.toRenderer.notifiesToFindInPageHasFocus(findInPageView);
  });
}
