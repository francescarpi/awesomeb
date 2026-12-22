import {
  ALLOWED_PERMISSIONS,
  Browser,
  config,
  HARMLESS_CHECK_PERMISSIONS,
  permissionKey,
  permissions,
} from '@/core';
import { withSystemLocationAccess } from '@/core/geolocation/system-location';
import { safeBrowsing } from '@/core/safe-browsing';
import { notification } from '@/core/browser/helpers';
import { t } from '~/i18n';
import { EDownloadStatus } from '~/types';
import {
  desktopCapturer,
  webContents,
  type DisplayMediaRequestHandlerHandlerRequest,
  type Session,
  type Streams,
} from 'electron';
import { DISPLAY_CAPTURE_PERMISSION } from '@/core/permissions/constants';
import type { IWinDesConTab } from '~/types';
import log from 'electron-log';
import path from 'path';
import fs from 'fs';

const scopeLog = log.scope('SessionEvents');

export function registerSessionEvents(browser: Browser, ses: Session) {
  // ----------------------------------------------------------------------------------------------- //
  ses.setDisplayMediaRequestHandler(
    (request, callback) => {
      void handleDisplayMediaRequest(browser, request, callback);
    },
    { useSystemPicker: true },
  );

  // ----------------------------------------------------------------------------------------------- //
  ses.on('will-download', async (_event, item, wc) => {
    const tabData = wc ? browser.getTabByWebContentsId(wc.id) : null;
    scopeLog.info(`Download: ${item.getFilename()} from tab: ${tabData?.tab.id ?? 'none'}`);

    const threat = [...item.getURLChain(), item.getURL()]
      .map((url) => safeBrowsing.check(url))
      .find((result) => result !== null);
    if (threat) {
      scopeLog.warn(`Blocked download of ${item.getFilename()} from ${item.getURL()}: ${threat}`);
      item.cancel();
      notification(
        t('notifications:downloadBlocked.title'),
        t('notifications:downloadBlocked.body', { fileName: item.getFilename() }),
      );
      return;
    }

    const downloadsFolder = config.getProperty('downloadsFolder');
    const filePath = path.join(downloadsFolder, item.getFilename());

    // Check if file already exists and modify the filename if necessary adding a number suffix
    let savePath = filePath;
    let fileIndex = 1;
    const fileExtension = path.extname(item.getFilename());
    const fileNameWithoutExt = path.basename(item.getFilename(), fileExtension);

    while (fs.existsSync(savePath)) {
      savePath = path.join(downloadsFolder, `${fileNameWithoutExt} (${fileIndex})${fileExtension}`);
      fileIndex++;
    }

    item.setSavePath(savePath);

    browser.downloads.add(item);

    item.on('updated', (_event, state) => {
      const download = browser.downloads.get(savePath);
      if (!download) {
        scopeLog.error(
          `FromSessionEvents: Download not found in browser for path ${savePath} during update.`,
        );
        return;
      }

      if (download.status === EDownloadStatus.Paused && !item.isPaused()) {
        scopeLog.info(`Download resumed: ${item.getFilename()}`);
        download.setStatus(EDownloadStatus.InProgress);
      }

      if (download.status === EDownloadStatus.Idle) {
        download.setStatus(EDownloadStatus.InProgress);
      }

      if (state === 'interrupted') {
        scopeLog.warn(`Download interrupted: ${item.getFilename()}`);
        download.setStatus(EDownloadStatus.Interrupted);
        return;
      }

      if (item.isPaused()) {
        scopeLog.info(`Download paused: ${item.getFilename()}`);
        download.setStatus(EDownloadStatus.Paused);
        return;
      }

      download.setReceivedBytes(item.getReceivedBytes());
    });

    item.on('done', (_event, state) => {
      const download = browser.downloads.get(savePath);
      if (!download) {
        scopeLog.error(
          `FromSessionEvents: Download not found in browser for path ${savePath} during update.`,
        );
        return;
      }

      switch (state) {
        case 'completed':
          download.setStatus(EDownloadStatus.Completed);
          return;
        case 'interrupted':
          download.setStatus(EDownloadStatus.Interrupted);
          return;
        case 'cancelled':
          download.setStatus(EDownloadStatus.Cancelled);
          return;
      }
    });
  });

  // ----------------------------------------------------------------------------------------------- //
  ses.setPermissionRequestHandler(async (webContents, requested, requestCallback, details) => {
    const permission = storedPermissionName(requested, details);
    const callback =
      permission === 'geolocation' ? withSystemLocationAccess(requestCallback) : requestCallback;

    if (config.isStandardPermissions && ALLOWED_PERMISSIONS.includes(permission)) {
      scopeLog.info(`Automatically granting standard permission: ${permission}`);
      callback(true);
      return;
    }

    const tabResult = browser.getTabByWebContentsId(webContents.id);
    if (!tabResult) {
      scopeLog.error(
        `Tab not found for WebContents ID ${webContents.id} during permission request.`,
      );
      callback(false);
      return;
    }

    const urlCandidate = requestFrameUrl(details) ?? webContents.getURL?.();

    if (!urlCandidate) {
      scopeLog.error('URL not found for WebContents during permission request.');
      callback(false);
      return;
    }

    const host = permissionKey(urlCandidate);
    if (!host) {
      scopeLog.error(`Invalid URL "${urlCandidate}" for permission request.`);
      callback(false);
      return;
    }

    const topLevelUrl = webContents.getURL() || urlCandidate;
    const permissionValue = permissions.get(host, permission);

    if (permissionValue === null && !browser.isTabAccessible(tabResult)) {
      scopeLog.info(`Permission ${permission} for ${host} denied: its desktop is locked`);
      callback(false);
      return;
    }

    scopeLog.info(
      `Permission request: host=${host}, permission=${permission}, storedValue=${permissionValue}`,
    );

    if (permissionValue !== null) {
      callback(permissionValue);
      return;
    }

    promptTabPermission(browser, tabResult, permission, host, topLevelUrl, callback);
  });

  // ----------------------------------------------------------------------------------------------- //
  ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    if (HARMLESS_CHECK_PERMISSIONS.has(permission)) {
      return true;
    }

    if (permission === 'deprecated-sync-clipboard-read') {
      return false;
    }

    const host = permissionKey(requestingOrigin);
    const stored = host ? permissions.get(host, permission) : null;
    return permission === 'geolocation' ? stored !== false : stored === true;
  });
}

function storedPermissionName(permission: string, details: unknown): string {
  if (permission !== 'openExternal') return permission;
  const { externalURL } = (details ?? {}) as { externalURL?: string };
  const scheme = /^([a-z][a-z\d+.-]*):/i.exec(externalURL ?? '')?.[1];
  return scheme ? `openExternal:${scheme.toLowerCase()}` : permission;
}

function promptTabPermission(
  browser: Browser,
  tabResult: IWinDesConTab,
  permission: string,
  host: string,
  topLevelUrl: string,
  callback: (granted: boolean) => void,
): void {
  const selectedTab = browser.selectedTab;
  if (selectedTab && selectedTab.desktop.id !== tabResult.desktop.id) {
    tabResult.window.selectTab(tabResult.tab.id);
  }

  const hasPendingRequest = tabResult.tab.requestPermission !== null;
  tabResult.tab.addPermissionRequest([permission, host, topLevelUrl, callback]);

  if (hasPendingRequest) {
    return;
  }

  tabResult.window.modal.open('request-permission', {
    query: {
      permission,
      host,
      url: topLevelUrl,
      tabId: tabResult.tab.id.toString(),
    },
  });
}

export async function handleDisplayMediaRequest(
  browser: Browser,
  request: DisplayMediaRequestHandlerHandlerRequest,
  callback: (streams: Streams) => void,
): Promise<void> {
  const deny = () => callback({});

  const wc = request.frame ? webContents.fromFrame(request.frame) : undefined;
  const tabResult = wc ? browser.getTabByWebContentsId(wc.id) : null;
  if (!wc || !tabResult || !browser.isTabAccessible(tabResult)) {
    scopeLog.info('Screen capture denied: no accessible tab for the request');
    deny();
    return;
  }

  const host = permissionKey(request.securityOrigin);
  if (!host) {
    deny();
    return;
  }

  const granted = await new Promise<boolean>((resolve) => {
    promptTabPermission(
      browser,
      tabResult,
      DISPLAY_CAPTURE_PERMISSION,
      host,
      wc.getURL() || request.securityOrigin,
      resolve,
    );
  });

  if (!granted) {
    deny();
    return;
  }

  const [screen] = await desktopCapturer.getSources({ types: ['screen'] });
  if (!screen) {
    deny();
    return;
  }

  callback(request.audioRequested ? { video: screen, audio: 'loopback' } : { video: screen });
}

function requestFrameUrl(
  details:
    | Electron.PermissionRequest
    | Electron.FilesystemPermissionRequest
    | Electron.MediaAccessPermissionRequest
    | Electron.OpenExternalPermissionRequest
    | undefined,
): string | undefined {
  if (!details) return undefined;
  if ('securityOrigin' in details && details.securityOrigin) {
    return details.securityOrigin;
  }
  return details.requestingUrl;
}
