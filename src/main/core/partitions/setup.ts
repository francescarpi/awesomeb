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
import type { Partition } from './partition';
import type { IPartitionsSyncResult } from './partitions';
import type { IConfigPartition } from '~/types';

const preparedSessions = new WeakSet<Session>();

export function setupPartitionSession(browser: Browser, partition: Partition): Promise<void> {
  if (!preparedSessions.has(partition.ses)) {
    preparedSessions.add(partition.ses);
    registerSessionEvents(browser, partition.ses);
    setupExtensionsServiceWorkerIPC(browser, partition.ses);
    registerWebStoreSession(partition.ses);
  }

  return Promise.all(
    browser.extensions.active.map((ext) => loadExtensionToSession(partition.ses, ext)),
  ).then(() => undefined);
}

export async function syncPartitions(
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
    await browser.replaceTab(tabId, partitions.default.id);
  }
}
