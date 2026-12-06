import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import log from 'electron-log';
import type { IAdBlockerCosmetics, IAdBlockerDomFeatures } from '~/types';
import { adblocker } from './index';

const scopeLog = log.scope('AdBlockerIPC');

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function cosmeticsFor(
  event: IpcMainEvent | IpcMainInvokeEvent,
  url: unknown,
  features?: IAdBlockerDomFeatures,
): IAdBlockerCosmetics | null {
  if (typeof url !== 'string' || !/^https?:/.test(url)) {
    return null;
  }

  try {
    return adblocker.getCosmetics({
      session: event.sender.session,
      url,
      frameId: event.frameId,
      processId: event.processId,
      features,
    });
  } catch (error) {
    scopeLog.error('Could not compute cosmetic filters:', error);
    return null;
  }
}

export function setupAdBlockerIPC() {
  ipcMain.on('adblocker:cosmetics-start', (event: IpcMainEvent, args?: { url?: unknown }) => {
    event.returnValue = cosmeticsFor(event, args?.url);
  });

  ipcMain.handle(
    'adblocker:cosmetics-update',
    (
      event: IpcMainInvokeEvent,
      args?: { url?: unknown; classes?: unknown; hrefs?: unknown; ids?: unknown },
    ) => {
      const { url, classes, hrefs, ids } = args ?? {};

      if (!isStringArray(classes) || !isStringArray(hrefs) || !isStringArray(ids)) {
        return null;
      }

      return cosmeticsFor(event, url, { classes, hrefs, ids });
    },
  );
}
