import { app } from 'electron';
import {
  Browser,
  setupCommandsIPC,
  setupBrowserIPC,
  setupDesktopIPC,
  setupWindowIPC,
  setupTabIPC,
  setupBookmarksIPC,
  setupProtocols,
  registerProtocols,
  setupDownloadsIPC,
  setupFaviconsIpc,
  setupTabMarksIpc,
  setupTabTagsIPC,
  setupCertificatesIPC,
  setupConfigIPC,
  setupExtensionsIPC,
  partitions,
  setupPromptsIpc,
  setupWebauthIpc,
  setupPermissionsIPC,
  setupShortcutsIPC,
  setupVisitHistoryIPC,
  config,
  setupWelcomeIPC,
  setupStarRequestIPC,
  scheduleStarRequest,
  setupMediaIPC,
  setupAppUpdaterIPC,
  setupAutomationIPC,
  setupAdBlockerIPC,
  safeBrowsing,
} from '@/core';
import { setupUIIPC } from '@/ui';
import { createWebStore, setupWebStoreIPC } from '@/core/webstore';
import { setupPartitionSession, setupPrivateSession } from '@/core/partitions/setup';
import { applyInstanceScope, resolveInstanceTag } from '@/instance';
import { setupLogs, setupAbout } from './boot';
import { registerAppEvents, startClosedTabsPurge } from './app.events';
import { registerOpenHandlers, attachOpenURL, discardPendingOpenURLs } from './app.open';
import { setupMenuIPC } from '@/menu';
import electronDl from 'electron-dl';
import { initI18n, setupI18nIPC } from '~/i18n';

export type { IModalProps } from './ui';

app.enableSandbox();
setupLogs();
setupAbout();
electronDl();
setupProtocols();

applyInstanceScope(resolveInstanceTag(process.argv, process.env));

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  registerOpenHandlers();

  app.whenReady().then(async () => {
    // Register extension IPC before any asynchronous startup work can load an extension.
    const browser = new Browser();
    setupExtensionsIPC(browser);

    await initI18n();

    setupAdBlockerIPC(browser);

    if (config.safeBrowsingEnabled) {
      void safeBrowsing.enable();
    }

    partitions.init();

    await Promise.all(
      partitions.allForExtensions.map((partition) => setupPartitionSession(browser, partition)),
    );
    setupPrivateSession(browser, partitions.private);

    registerProtocols(browser);

    registerAppEvents(browser);

    setupUIIPC(browser);
    setupCommandsIPC(browser);
    setupBrowserIPC(browser);
    setupDesktopIPC(browser);
    setupWindowIPC(browser);
    setupMenuIPC(browser);
    setupTabIPC(browser);
    setupBookmarksIPC(browser);
    setupVisitHistoryIPC(browser);
    setupDownloadsIPC(browser);
    setupFaviconsIpc(browser);
    setupTabMarksIpc(browser);
    setupTabTagsIPC(browser);
    setupCertificatesIPC(browser);
    setupConfigIPC(browser);
    setupPromptsIpc(browser);
    setupWebauthIpc(browser);
    setupPermissionsIPC(browser);
    setupShortcutsIPC(browser);
    setupWelcomeIPC(browser);
    setupStarRequestIPC(browser);
    setupMediaIPC(browser);
    setupAppUpdaterIPC(browser);
    setupI18nIPC(browser);
    setupAutomationIPC(browser);
    setupWebStoreIPC(createWebStore(browser), browser);

    if (config.wasConfigured) {
      await browser.loadSession();
      attachOpenURL(browser);
      scheduleStarRequest(browser);
    } else {
      browser.showWelcome();
      discardPendingOpenURLs();
    }

    startClosedTabsPurge(browser);
    browser.extensions.updater.start();
  });
}
