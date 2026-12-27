import type { Session } from 'electron';
import {
  type Browser,
  adblocker,
  config,
  loadExtensionToSession,
  partitions,
  registerSessionEvents,
  setupExtensionsServiceWorkerIPC,
} from '@/core';
import { registerWebStoreSession } from '@/core/webstore/session';
import { installRequestFilter } from '@/core/requests/request-filter';
import { registerUiProtocol } from '@/core/browser/protocols';

const EXTENSION_POPUP_UI_PAGES = ['extension-popup-failed'];
import type { Partition } from './partition';
import type { IPartitionsSyncResult } from './partitions';
import type { IConfigPartition } from '~/types';
import log from 'electron-log';

const scopeLog = log.scope('PartitionsSetup');

const preparedSessions = new WeakSet<Session>();

export function setupPartitionSession(browser: Browser, partition: Partition): Promise<void> {
  if (!preparedSessions.has(partition.ses)) {
    preparedSessions.add(partition.ses);
    registerSessionEvents(browser, partition.ses);
    installRequestFilter(browser, partition.ses);
    setupExtensionsServiceWorkerIPC(browser, partition.ses);
    registerWebStoreSession(partition.ses);
    registerUiProtocol(partition.ses, EXTENSION_POPUP_UI_PAGES);
  }

  return Promise.all(
    browser.extensions.active.map((ext) => loadExtensionToSession(partition.ses, ext)),
  ).then(() => browser.extensions.notifyStartup(partition.ses));
}

export function setupPrivateSession(browser: Browser, partition: Partition): void {
  if (preparedSessions.has(partition.ses)) return;
  preparedSessions.add(partition.ses);
  registerSessionEvents(browser, partition.ses);
  installRequestFilter(browser, partition.ses);
}

let syncQueue: Promise<unknown> = Promise.resolve();

export function syncPartitions(
  browser: Browser,
  partitionConfigs: IConfigPartition[],
): Promise<IPartitionsSyncResult> {
  const run = syncQueue.then(() => applyPartitions(browser, partitionConfigs));
  syncQueue = run.catch((error) => scopeLog.error('Could not sync partitions:', error));
  return run;
}

async function applyPartitions(
  browser: Browser,
  partitionConfigs: IConfigPartition[],
): Promise<IPartitionsSyncResult> {
  const result = partitions.sync(partitionConfigs);

  for (const partition of result.removed) {
    adblocker.disableInSession(partition.ses);
    await moveTabsToDefault(browser, partition);
  }

  for (const partition of result.added) {
    await setupPartitionSession(browser, partition);
    if (config.adBlockEnabled) {
      await adblocker.enable([partition.ses]);
    }
  }

  return result;
}

async function moveTabsToDefault(browser: Browser, partition: Partition): Promise<void> {
  const tabIds = browser.tabs
    .filter(({ tab }) => tab.partition === partition)
    .map(({ tab }) => tab.id);

  for (const tabId of tabIds) {
    const moved = await browser.replaceTab(tabId, partitions.default.id, { allowEmpty: true });
    if (!moved) {
      scopeLog.warn(`Could not move tab ${tabId} out of removed partition ${partition.id}`);
    }
  }
}
