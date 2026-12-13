import { Browser } from '@/core';
import log from 'electron-log';
import { webauthGet, webauthCreate, unknownSender } from './webauth';
import { createHandler } from '@/utils';
import { type IpcMainInvokeEvent } from 'electron';

const scopeLog = log.scope('WebauthIPC');

export function setupWebauthIpc(browser: Browser) {
  //--------------------------------------------------------------------------------------
  createHandler<{ event: IpcMainInvokeEvent; publicKey: unknown }>(
    'webauth:get',
    'handle',
    browser,
    [],
    async ({ event, publicKey }) => {
      const tabData = browser.getTabByWebContentsId(event.sender.id);
      if (!tabData) {
        scopeLog.warn('webauth:get called from unknown webContents');
        return unknownSender();
      }

      return webauthGet(event, tabData, publicKey);
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ event: IpcMainInvokeEvent; publicKey: unknown }>(
    'webauth:create',
    'handle',
    browser,
    [],
    async ({ event, publicKey }) => {
      const tabData = browser.getTabByWebContentsId(event.sender.id);
      if (!tabData) {
        scopeLog.warn('webauth:create called from unknown webContents');
        return unknownSender();
      }

      return webauthCreate(event, tabData, publicKey);
    },
  );
}
