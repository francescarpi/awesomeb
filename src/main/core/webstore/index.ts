import type { Browser } from '@/core';
import { partitions } from '@/core/partitions';
import { WebStore } from './webstore';
import { createWebStoreHost } from './host';

export { WebStore } from './webstore';
export { setupWebStoreIPC } from './ipc';
export { registerWebStoreSession } from './session';

export function createWebStore(browser: Browser): WebStore {
  const webstore = new WebStore(
    browser.extensions,
    {
      isPrivateSession: (ses) => ses === partitions.private.ses,
      isExtensionSession: (ses) => partitions.allForExtensions.some((p) => p.ses === ses),
    },
    createWebStoreHost(browser),
  );
  webstore.watch(browser.eventsChannel);
  return webstore;
}
