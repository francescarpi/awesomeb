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
  type BrowserWindow,
  type DisplayMediaRequestHandlerHandlerRequest,
  type DownloadItem,
  type Session,
  type Streams,
} from 'electron';
import type { Download } from '@/core/downloads/download';
import {
  askWhereToSave,
  canAskWhereToSave,
  createTemporaryPath,
  moveTemporaryFile,
  removeTemporaryFile,
  unusedPath,
} from '@/core/downloads/save-questions';
import { DISPLAY_CAPTURE_PERMISSION } from '@/core/permissions/constants';
import type { IWinDesConTab } from '~/types';
import log from 'electron-log';

const scopeLog = log.scope('SessionEvents');

function downloadHost(...urls: (string | undefined)[]): string {
  for (const url of urls) {
    try {
      const { host, origin } = new URL(url?.replace(/^blob:/, '') ?? '');
      if (host) return host;
      if (origin !== 'null') return origin;
    } catch {
      continue;
    }
  }
  return 'AwesomeB';
}

const DONE_STATUS = {
  completed: EDownloadStatus.Completed,
  interrupted: EDownloadStatus.Interrupted,
  cancelled: EDownloadStatus.Cancelled,
};

function updateDownload(
  download: Download,
  item: DownloadItem,
  state: 'progressing' | 'interrupted',
) {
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
}

async function downloadAfterAsking(
  browser: Browser,
  item: DownloadItem,
  { folder, host, window }: { folder: string; host: string; window: BrowserWindow | null },
) {
  const fileName = item.getFilename();
  const temporaryPath = createTemporaryPath(folder);
  item.setSavePath(temporaryPath);

  let download: Download | null = null;
  let finished: keyof typeof DONE_STATUS | null = null;

  const finish = async () => {
    if (!finished) return;
    if (!download) {
      if (finished !== 'completed') await removeTemporaryFile(temporaryPath);
      return;
    }
    if (finished !== 'completed') {
      await removeTemporaryFile(temporaryPath);
      download.setStatus(DONE_STATUS[finished]);
      return;
    }
    try {
      await moveTemporaryFile(temporaryPath, download.savePath);
      download.setReceivedBytes(item.getReceivedBytes());
      download.setStatus(EDownloadStatus.Completed);
    } catch (error) {
      scopeLog.error(`Could not save ${fileName} to ${download.savePath}: ${error}`);
      await removeTemporaryFile(temporaryPath);
      download.setStatus(EDownloadStatus.Interrupted);
    }
  };

  item.on('updated', (_event, state) => {
    if (download) updateDownload(download, item, state);
  });
  item.on('done', (_event, state) => {
    finished = state;
    void finish();
  });

  const message = t('notifications:saveDownload.message', { host, fileName });
  const target = await askWhereToSave({
    window,
    options: () => ({ defaultPath: unusedPath(folder, fileName), title: message, message }),
    isNeeded: () => finished === null || finished === 'completed',
  }).catch((error) => {
    scopeLog.error(`Could not ask where to save ${fileName}: ${error}`);
    return null;
  });

  if (!target) {
    if (!finished) item.cancel();
    await removeTemporaryFile(temporaryPath);
    return;
  }

  download = browser.downloads.add(item, target);
  await finish();
}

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

    if (!config.askBeforeDownload) {
      item.setSavePath(unusedPath(downloadsFolder, item.getFilename()));
      const download = browser.downloads.add(item);
      item.on('updated', (_event, state) => updateDownload(download, item, state));
      item.on('done', (_event, state) => download.setStatus(DONE_STATUS[state]));
      return;
    }

    if (!canAskWhereToSave()) {
      scopeLog.warn(`Cancelled download of ${item.getFilename()}: too many pending questions`);
      item.cancel();
      notification(
        t('notifications:downloadsTooMany.title'),
        t('notifications:downloadsTooMany.body', { fileName: item.getFilename() }),
      );
      return;
    }

    await downloadAfterAsking(browser, item, {
      folder: downloadsFolder,
      host: downloadHost(item.getURL(), wc?.getURL()),
      window: tabData?.window.bw ?? null,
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

export function promptTabPermission(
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
