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
  setupExtensionsServiceWorkerIPC,
  partitions,
  setupPromptsIpc,
  registerSessionEvents,
  loadExtensionToSession,
  setupWebauthIpc,
  setupPermissionsIPC,
  setupShortcutsIPC,
  setupVisitHistoryIPC,
  config,
  setupWelcomeIPC,
  setupMediaIPC,
  setupAppUpdaterIPC,
  setupAutomationIPC,
  setupAdBlockerIPC,
} from '@/core';
import { setupUIIPC } from '@/ui';
import { createWebStore, registerWebStoreSession, setupWebStoreIPC } from '@/core/webstore';
import { applyInstanceScope, resolveInstanceTag } from '@/instance';
import { setupLogs, setupAbout, setupFeatures } from './boot';
import { registerAppEvents, startClosedTabsPurge } from './app.events';
import { registerOpenHandlers, attachOpenURL, discardPendingOpenURLs } from './app.open';
import { setupMenuIPC } from '@/menu';
import electronDl from 'electron-dl';
import { initI18n, setupI18nIPC } from '~/i18n';

export type { IModalProps } from './ui';

setupLogs();
setupAbout();
setupFeatures();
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

    partitions.init();

    const extPromises = new Set<Promise<void>>();

    for (const partition of partitions.allForExtensions) {
      registerSessionEvents(browser, partition.ses);
      setupExtensionsServiceWorkerIPC(browser, partition.ses);
      registerWebStoreSession(partition.ses);
      for (const ext of browser.extensions.active) {
        extPromises.add(loadExtensionToSession(partition.ses, ext));
      }
    }

    await Promise.all(extPromises);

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
    setupMediaIPC(browser);
    setupAppUpdaterIPC(browser);
    setupI18nIPC(browser);
    setupAutomationIPC(browser);
    setupWebStoreIPC(createWebStore(browser), browser);

    if (config.wasConfigured) {
      await browser.loadSession();
      attachOpenURL(browser);
    } else {
      browser.showWelcome();
      discardPendingOpenURLs();
    }

    startClosedTabsPurge(browser);
    browser.extensions.updater.start();
  });
}
