import { Browser, permissions, Window, FindInPage, safeBrowsing } from '@/core';
import {
  createHandler,
  windowChecker,
  findInPageChecker,
  tabChecker,
  certificateErrorChecker,
  safeBrowsingWarningChecker,
  modalChecker,
  viewChecker,
} from '@/utils';
import { FindInPageOptions, Certificate, type IpcMainInvokeEvent } from 'electron';
import type {
  IWinDesConTab,
  TFindInPageAction,
  THistoryDirection,
  TTabPreviewAction,
  TTabId,
} from '~/types';
import log from 'electron-log';
import { CertificateError } from '@/core/tab/certificate-error';
import { SafeBrowsingWarning } from '@/core/tab/safe-browsing-warning';
import { isWebUrl } from '@/core/tab/helpers';
import { DISPLAY_CAPTURE_PERMISSION } from '@/core/permissions/constants';

const scopeLog = log.scope('TabIPC');

export function setupTabIPC(browser: Browser) {
  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window }>(
    'tabs:get-tab-containers',
    'handle',
    browser,
    [windowChecker],
    async ({ win }) => {
      return browser.renderer.tabContainers(win);
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ tab: IWinDesConTab; direction: THistoryDirection }>(
    'tabs:get-history',
    'handle',
    browser,
    [windowChecker, viewChecker.bind(null, ['contextual-modal']), tabChecker],
    async ({ tab, direction }) => {
      return browser.renderer.tabHistory(tab.tab, direction);
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ tab: IWinDesConTab }>(
    'tabs:close-find-in-tab',
    'on',
    browser,
    [tabChecker, findInPageChecker],
    async ({ tab }) => {
      tab.tab.webContents.stopFindInPage('clearSelection');
      tab.tab.stopFindInPage();
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{
    tab: IWinDesConTab;
    query: string;
    action: TFindInPageAction;
    findInPage: FindInPage;
  }>(
    'tabs:find-in-page-action',
    'handle',
    browser,
    [tabChecker, findInPageChecker],
    async ({ tab, query, action, findInPage }) => {
      const wc = tab.tab.webContents;

      if (query.trim() === '') {
        wc.stopFindInPage('clearSelection');
        return null;
      }

      const options: FindInPageOptions = {};
      if (action === 'next') {
        options.findNext = true;
      } else if (action === 'previous') {
        options.forward = false;
      } else {
        options.forward = true;
      }

      const requestId = wc.findInPage(query, options);
      findInPage.addSearch(requestId, query, action);
      return requestId;
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ tab: IWinDesConTab; emoji: string | null }>(
    'tabs:set-emoji',
    'on',
    browser,
    [tabChecker],
    async ({ tab, emoji }) => {
      tab.tab.setEmoji(emoji);
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ tab: IWinDesConTab }>(
    'tabs:retry-failed',
    'on',
    browser,
    [tabChecker],
    async ({ tab }) => {
      tab.tab.clearFailLoad();
      tab.tab.webContents.reload();
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{
    win: Window;
    tab: IWinDesConTab;
    data: { username: string; password: string } | null;
  }>('tabs:login', 'on', browser, [windowChecker, tabChecker], async ({ win, tab, data }) => {
    if (!tab.tab.basicAuthCallback) {
      scopeLog.warn(
        `Login IPC: Tab ${tab.tab.id} in window ${win.id} does not have a basicAuthCallback set`,
      );
      return;
    }

    win.modal.close();

    if (data) {
      tab.tab.basicAuthCallback(data.username, data.password);
    } else {
      tab.tab.basicAuthCallback();
    }

    tab.tab.setBasicAuthCallback(null);
  });

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window; tab: IWinDesConTab; fingerprint: string | null }>(
    'tabs:client-certificate',
    'on',
    browser,
    [windowChecker, tabChecker],
    async ({ tab, win, fingerprint }) => {
      if (!tab.tab.clientCertificates) {
        scopeLog.warn(
          `Client Certificate IPC: Tab ${tab.tab.id} in window ${win.id} does not have clientCertificates set`,
        );
        return;
      }

      const [certificates, callback] = tab.tab.clientCertificates;

      win.modal.close();

      if (fingerprint) {
        const certificate = certificates.find((cert) => cert.fingerprint === fingerprint);
        if (certificate) {
          callback(certificate);
        } else {
          scopeLog.warn(
            `Client Certificate IPC: Certificate with fingerprint ${fingerprint} not found for tab ${tab.tab.id} in window ${win.id}`,
          );
          callback(null as unknown as Certificate);
        }
      } else {
        callback(null as unknown as Certificate);
      }

      tab.tab.setClientCertificates(null);
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ certificateError: CertificateError; tab: IWinDesConTab }>(
    'tabs:trust-certificate-error',
    'on',
    browser,
    [tabChecker, certificateErrorChecker],
    async ({ certificateError, tab }) => {
      certificateError.callback(true);
      tab.tab.cleanCertificateError();
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ safeBrowsingWarning: SafeBrowsingWarning; tab: IWinDesConTab }>(
    'tabs:proceed-safe-browsing-warning',
    'on',
    browser,
    [tabChecker, safeBrowsingWarningChecker],
    async ({ safeBrowsingWarning, tab }) => {
      safeBrowsing.allow(safeBrowsingWarning.url);
      tab.tab.clearSafeBrowsingWarning();
      await tab.tab.loadURL(safeBrowsingWarning.url);
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ tab: IWinDesConTab }>(
    'tabs:leave-safe-browsing-warning',
    'on',
    browser,
    [tabChecker, safeBrowsingWarningChecker],
    async ({ tab }) => {
      tab.tab.clearSafeBrowsingWarning();
      const currentUrl = tab.tab.webContents.getURL();
      if (!currentUrl || currentUrl === 'about:blank') {
        await browser.performCommand(tab.window, 'close-tab', { tabId: tab.tab.id });
      }
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ tab: IWinDesConTab; win: Window; value: boolean }>(
    'tabs:grant-permission',
    'on',
    browser,
    [windowChecker, tabChecker, modalChecker],
    async ({ tab, win, value }) => {
      if (!tab.tab.requestPermission) {
        scopeLog.warn(
          `Grant Permission IPC: Tab ${tab} in window ${win.id} does not have requestPermission set`,
        );
        return;
      }

      const request = tab.tab.requestPermission;
      const permission = request[0];
      const host = request[1];
      const callback = request[3];

      callback(value);
      if (permission !== DISPLAY_CAPTURE_PERMISSION) {
        permissions.set(host, permission, value);
      }
      tab.tab.resolvePermissionRequest();
      win.modal.close();

      const nextRequest = tab.tab.requestPermission;
      if (!nextRequest) {
        return;
      }

      win.modal.open('request-permission', {
        query: {
          permission: nextRequest[0],
          host: nextRequest[1],
          url: nextRequest[2],
          tabId: tab.tab.id.toString(),
        },
      });
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ tab: IWinDesConTab; url: string }>(
    'tabs:open-tab-preview',
    'on',
    browser,
    [tabChecker],
    async ({ tab, url }) => {
      if (!isWebUrl(url)) {
        scopeLog.warn(`Refused to open a tab preview for ${String(url)}`);
        return;
      }

      if (tab.window.floatingTabContentShown?.tab === tab.tab) {
        await browser.openURL(url, {
          targetId: `desktop-${tab.desktop.id}`,
          partitionId: tab.tab.partition.id,
          activeTabContainerId: tab.tabContainer.id,
          window: tab.window,
          selectTab: true,
        });
        return;
      }

      browser.openTabPreview(tab.window, tab.tab, url);
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{
    tab: IWinDesConTab;
    event: IpcMainInvokeEvent;
    action: TTabPreviewAction;
  }>('tabs:tab-preview-action', 'on', browser, [tabChecker], async ({ tab, event, action }) => {
    const tabPreview = tab.tab.tabPreview;
    if (!tabPreview) {
      scopeLog.warn(`No preview tab found for parent tab ID ${tab.tab.id}`);
      return;
    }

    if (tabPreview.webContentsId !== event.sender.id) {
      scopeLog.warn(
        `Sender webContents ID ${event.sender.id} does not match preview tab's webContentsId ${tabPreview.webContentsId}`,
      );
      return;
    }

    browser.performCommand(tab.window, `${action}-tab-preview`);
  });

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window }>(
    'tabswitcher:get',
    'handle',
    browser,
    [windowChecker],
    async ({ win }) => {
      return browser.renderer.tabSwitcherData(win);
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window; tabIds: TTabId[] }>(
    'tabs:close',
    'handle',
    browser,
    [windowChecker],
    async ({ win, tabIds }) => {
      const selected = win.selectedTab;

      await Promise.all(tabIds.map((id) => browser.closeTab(id, { emit: false })));

      if (selected && tabIds.includes(selected.tab.id)) {
        const next = win.getLastAccessedTab({ desktop: selected.desktop, ignore: tabIds });
        if (next) await win.selectTab(next.tab.id);
      }

      browser.eventsChannel.emit('window:tab-did-close', win);
    },
  );
}
