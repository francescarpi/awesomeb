import { canFetchForPage } from '@/core/requests/request-filter';
import { tabWebContentsMenu } from '@/menu';
import { Tab } from './tab';
import { canWebPageOpen, isInternalUrl } from './helpers';
import { guardPopup } from './popup';
import contextMenu from 'electron-context-menu';
import log from 'electron-log';
import { HandlerDetails, WebContents, Certificate } from 'electron';
import { windowOpenHadler, Browser, TabContainer, triggerAggressiveShortcut } from '@/core';
import type { IWinDesConTab } from '~/types';

const scopeLog = log.scope('TabEvents');

export function checkIfRequireAttention(browser: Browser, tab: Tab) {
  const selectedDesktopResult = browser.selectedDesktop;
  const tabResult = browser.getTab(tab.id);
  if (!tabResult) {
    return;
  }
  if (tabResult.window.floatingTabContentShown?.tab === tab) {
    tab.setRequireAttention(false);
    return;
  }
  tab.setRequireAttention(selectedDesktopResult?.desktop.id !== tabResult.desktop.id);
}

export function findOpenTabsAsChildContainer(
  tabData: IWinDesConTab | null,
): TabContainer | undefined {
  if (!tabData) {
    return undefined;
  }

  const rootContainer = rootContainerOf(tabData.tabContainer);
  const hasFlag = rootContainer.tabs.some((t) => t.openTabsAsChild);

  return hasFlag ? rootContainer : undefined;
}

function rootContainerOf(container: TabContainer): TabContainer {
  let current: TabContainer = container;
  while (current.parent !== null) {
    current = current.parent;
  }
  return current;
}

export function blockExternalNavigation(browser: Browser, tab: Tab, url: string): boolean {
  if (!tab.isInternal || isInternalUrl(url)) {
    return false;
  }

  scopeLog.warn(`Blocked navigation of internal Tab ${tab.id} to ${url}, opening it in a new tab`);
  browser.openURL(url, { selectTab: true });
  return true;
}

export function registerTabEvents(browser: Browser, tab: Tab) {
  if (tab.eventsRegistered) {
    scopeLog.info(
      `Tab events already registered for Tab ID ${tab.id}, skipping duplicate registration`,
    );
    return;
  }

  tab.eventsRegistered = true;

  //--------------------------------------------------------------------------------------
  // Capture Ctrl+Tab at the webContents level (before the page sees the event) so the
  // tab switcher works even on pages like Excalidraw that call preventDefault() on keydown
  // and would otherwise block the Menu accelerator.
  tab.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') {
      return;
    }

    if (input.key === 'Tab' && input.control && !input.meta && !input.alt && !input.shift) {
      const result = browser.getTab(tab.id);
      if (result && !result.window.isTabSwitcherVisible) {
        event.preventDefault();
        result.window.showTabSwitcher();
      }
      return;
    }

    if (!tab.isInternal && triggerAggressiveShortcut(input)) {
      event.preventDefault();
    }
  });

  //--------------------------------------------------------------------------------------
  tab.webContents.on('will-navigate', (event, url) => {
    if (blockExternalNavigation(browser, tab, url) || tab.guardNavigation(url)) {
      event.preventDefault();
    }
  });

  //--------------------------------------------------------------------------------------
  tab.webContents.on('will-redirect', (event, url, _isInPlace, isMainFrame) => {
    if (isMainFrame && (blockExternalNavigation(browser, tab, url) || tab.guardNavigation(url))) {
      event.preventDefault();
    }
  });

  //--------------------------------------------------------------------------------------
  tab.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument && tab.guardNavigation(details.url)) {
      tab.webContents.stop();
    }
  });

  //--------------------------------------------------------------------------------------
  tab.webContents.on('did-start-loading', () => {
    tab.setLoading(true);
  });

  //--------------------------------------------------------------------------------------
  tab.webContents.on('did-stop-loading', () => {
    tab.setLoading(false);
  });

  //--------------------------------------------------------------------------------------
  tab.webContents.on('did-navigate', (_event, url, _httpResponseCode, _httpStatusText) => {
    tab.clearSafeBrowsingWarning();
    tab.recordHistoryVisit();
    tab.setUrl(url);
    browser.mediaManager.updateCall(tab.id, null);
  });

  //--------------------------------------------------------------------------------------
  tab.webContents.on('render-process-gone', () => {
    browser.mediaManager.updateCall(tab.id, null);
  });

  //--------------------------------------------------------------------------------------
  tab.webContents.on(
    'did-navigate-in-page',
    (_event, url, isMainFrame, _frameProcessId, _frameRoutingId) => {
      if (isMainFrame) {
        tab.recordHistoryVisit();
        tab.setUrl(url);
      }
    },
  );

  //--------------------------------------------------------------------------------------
  tab.webContents.on('page-title-updated', (_event, title, _explicitSet) => {
    const changed = tab.setTitle(title);
    if (changed) {
      checkIfRequireAttention(browser, tab);
    }
  });

  // ----------------------------------------------------------------------------------------------- //
  tab.webContents.on('found-in-page', async (_event, result) => {
    if (!tab.findInPage) {
      scopeLog.warn(`Received found-in-page event for Tab ${tab.id} but no search in progress.`);
      return;
    }

    const { requestId } = result;
    tab.findInPage.setResult(requestId, result);
  });

  // ----------------------------------------------------------------------------------------------- //
  tab.webContents.on('page-favicon-updated', async (_event, favicons) => {
    if (favicons && favicons.length > 0) {
      const faviconData = await browser.favicons.parseFavicon(
        tab.id,
        favicons[0],
        tab.url as string,
        {
          persist: !tab.partition.private,
          canFetch: (url) => canFetchForPage(tab.partition.ses, tab.url as string, url),
        },
      );

      if (!faviconData) {
        return;
      }
      const hasChanged = tab.setFavicon(faviconData);
      if (hasChanged) {
        checkIfRequireAttention(browser, tab);
      }
    }
  });

  // ----------------------------------------------------------------------------------------------- //
  tab.webContents.on('media-started-playing', async () => {
    checkIfRequireAttention(browser, tab);
    browser.mediaManager.addSession(tab.id, {
      tabId: tab.id,
      favicon: tab.favicon,
      wc: tab.webContents,
      startedAt: Date.now(),
    });
  });

  // ----------------------------------------------------------------------------------------------- //
  tab.webContents.on('media-paused', async () => {
    browser.mediaManager.requestInfo(tab.id, 'paused');
  });

  // ----------------------------------------------------------------------------------------------- //
  tab.webContents.on('enter-html-full-screen', () => {
    browser.getTab(tab.id)?.window.setFullScreenTab(tab.id);
  });

  // ----------------------------------------------------------------------------------------------- //
  tab.webContents.on('focus', async () => {
    tab.setRequireAttention(false);

    const selected = browser.selectedTab;
    if (
      selected &&
      selected.tab.id !== tab.id &&
      tab.webContentsView.getVisible() &&
      selected.window.floatingTabContentShown?.tab !== tab
    ) {
      selected.window.selectTab(tab.id);
    }
  });

  // ----------------------------------------------------------------------------------------------- //
  tab.webContents.on(
    'did-fail-load',
    async (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      event.preventDefault();
      if (!isMainFrame || errorCode === -3) {
        return;
      }

      if (errorCode === -310) {
        scopeLog.info('Ignoring ERR_TOO_MANY_REDIRECTS (-310) error');
        tab.webContents.reload();
        return;
      }

      tab.setUrl(validatedURL);
      tab.setFailLoad(errorCode, errorDescription, validatedURL);
    },
  );

  // ----------------------------------------------------------------------------------------------- //
  tab.webContents.on('select-client-certificate', async (event, url, certificateList, callback) => {
    event.preventDefault();

    const tabInfo = browser.getTab(tab.id);
    if (!tabInfo) {
      scopeLog.error(
        `Failed to find Tab with ID ${tab.id} for client certificate selection. Aborting certificate selection.`,
      );
      callback(null as unknown as Certificate);
      return;
    }

    if (!browser.isTabAccessible(tabInfo)) {
      scopeLog.info(`Client certificate selection for ${url} cancelled: its desktop is locked`);
      callback(null as unknown as Certificate);
      return;
    }

    tab.setClientCertificates([certificateList, callback]);

    const certificates = certificateList
      .map((cert) => `${cert.fingerprint}|${cert.subjectName}`)
      .join(',');

    tabInfo.window.modal.open('client-certificate', {
      query: {
        winId: tabInfo.window.id.toString(),
        tabId: tab.id.toString(),
        url,
        certificates,
      },
    });
  });

  // ----------------------------------------------------------------------------------------------- //
  tab.webContents.on(
    'certificate-error',
    async (event, url, error, _certificate, callback, isMainFrame) => {
      if (!isMainFrame) {
        return;
      }

      event.preventDefault();
      tab.setCertificateError(url, error, callback);
    },
  );

  // ----------------------------------------------------------------------------------------------- //
  tab.webContents.on('devtools-open-url', async (_event, url) => {
    browser.openURL(url, { selectTab: true });
  });

  // ----------------------------------------------------------------------------------------------- //
  tab.webContents.on('update-target-url', (_event, url) => {
    const tabData = browser.getTab(tab.id);
    if (!tabData || tabData.tab.webContents === undefined) {
      return;
    }

    if (url) {
      tabData.tab.webContents.send('tab:url-info-show', { url });
    } else {
      tabData.tab.webContents.send('tab:url-info-hide');
    }
  });

  // ----------------------------------------------------------------------------------------------- //
  tab.webContents.on('did-create-window', (popup) => {
    guardPopup(browser, popup);
  });

  // ----------------------------------------------------------------------------------------------- //
  tab.webContents.setWindowOpenHandler((details: HandlerDetails) => {
    const tabData = browser.getTab(tab.id);
    if (tabData && !browser.isTabAccessible(tabData)) {
      scopeLog.info(`Window open for ${details.url} denied: its desktop is locked`);
      return { action: 'deny' };
    }
    const parentTabContainer = findOpenTabsAsChildContainer(tabData);
    if (tab.isInternal) {
      scopeLog.info(`Window open for ${details.url} from internal Tab ${tab.id} opened as a tab`);
      browser.openURL(details.url, { selectTab: true, parentTabContainer });
      return { action: 'deny' };
    }
    const canOpen = canWebPageOpen(
      tab.webContents.getURL(),
      details.url,
      (id) => browser.extensions.getExtension(id)?.manifest,
    );
    if (!canOpen) {
      scopeLog.warn(`Window open for ${details.url} from Tab ${tab.id} denied`);
      return { action: 'deny' };
    }
    return windowOpenHadler(browser, details, parentTabContainer);
  });

  //--------------------------------------------------------------------------------------
  const window = tab.webContents;
  // This patch is needed because "electron-dl" accesses session via webContents
  // of the window => window_.webContents.session
  // @ts-expect-error As we are patching the window object, we can ignore the type error here
  window.webContents = tab.webContents;

  contextMenu({
    window,
    menu: (actions, params, browserWindow, dictionarySuggestions) => {
      const tabData = browser.getTab(tab.id);
      if (!tabData) {
        scopeLog.warn(`Context menu: No tab data found for Tab ID ${tab.id}`);
        return [];
      }

      return tabWebContentsMenu(
        browser,
        tabData,
        actions,
        params,
        browserWindow as WebContents,
        dictionarySuggestions,
      );
    },
  });
}
