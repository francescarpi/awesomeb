import type { BrowserWindow, Event } from 'electron';
import log from 'electron-log';
import type { Browser } from '@/core';
import { safeBrowsing } from '@/core/safe-browsing';
import { canWebPageOpen } from './helpers';

const scopeLog = log.scope('Popup');

export function popupTitle(url: string, pageTitle: string): string {
  let host: string;
  try {
    host = new URL(url).host || url;
  } catch {
    host = url;
  }
  if (!host) return pageTitle;
  return pageTitle && pageTitle !== host ? `${host} — ${pageTitle}` : host;
}

export function guardPopup(browser: Browser, popup: BrowserWindow): void {
  const wc = popup.webContents;

  const reopenAsTab = (url: string): boolean => {
    const threat = safeBrowsing.check(url);
    if (!threat) return false;
    scopeLog.warn(`Closed popup navigating to ${url}: ${threat}`);
    void browser.openURL(url, { selectTab: true });
    if (!popup.isDestroyed()) popup.destroy();
    return true;
  };

  wc.setWindowOpenHandler((details) => {
    const canOpen = canWebPageOpen(
      wc.getURL(),
      details.url,
      (id) => browser.extensions.getExtension(id)?.manifest,
    );
    if (canOpen) void browser.openURL(details.url, { selectTab: true });
    return { action: 'deny' };
  });

  wc.on('will-navigate', (event: Event, url: string) => {
    if (reopenAsTab(url)) event.preventDefault();
  });

  wc.on('will-redirect', (event: Event, url: string, _isInPlace: boolean, isMainFrame: boolean) => {
    if (isMainFrame && reopenAsTab(url)) event.preventDefault();
  });

  wc.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument && reopenAsTab(details.url)) {
      if (!wc.isDestroyed()) wc.stop();
    }
  });

  const refreshTitle = () => {
    if (popup.isDestroyed()) return;
    popup.setTitle(popupTitle(wc.getURL(), wc.getTitle()));
  };

  popup.on('page-title-updated', (event) => {
    event.preventDefault();
    refreshTitle();
  });
  wc.on('did-navigate', refreshTitle);
  wc.on('did-navigate-in-page', refreshTitle);
}
