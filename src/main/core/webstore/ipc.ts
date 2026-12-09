import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { Browser, Window } from '@/core';
import { createHandler, modalChecker, windowChecker } from '@/utils';
import type { WebStore } from './webstore';

export function setupWebStoreIPC(webstore: WebStore, browser: Browser) {
  ipcMain.handle('webstore:begin-install', (event, details: unknown) =>
    webstore.beginInstall(event, details),
  );
  ipcMain.handle('webstore:complete-install', (event, id: unknown) =>
    webstore.completeInstall(event, id),
  );
  ipcMain.handle('webstore:get-extension-status', (event, id: unknown) =>
    webstore.getExtensionStatus(event, id),
  );
  ipcMain.handle('webstore:management-get-all', (event) => webstore.getAll(event));
  ipcMain.handle('webstore:management-get', (event, id: unknown) => webstore.get(event, id));
  ipcMain.handle('webstore:management-uninstall', (event, id: unknown, options: unknown) =>
    webstore.uninstall(event, id, options),
  );
  ipcMain.handle('webstore:management-set-enabled', (event, id: unknown, enabled: unknown) =>
    webstore.setEnabled(event, id, enabled),
  );

  createHandler<{ win: Window; event: IpcMainInvokeEvent }>(
    'webstore:install-prompt-get',
    'handle',
    browser,
    [windowChecker, modalChecker],
    async ({ win, event }) => webstore.installPrompt(win.id, event.sender.id),
  );

  createHandler<{ win: Window; event: IpcMainInvokeEvent; accepted: unknown }>(
    'webstore:install-prompt-respond',
    'handle',
    browser,
    [windowChecker, modalChecker],
    async ({ win, event, accepted }) =>
      webstore.respondInstallPrompt(win.id, event.sender.id, accepted === true),
  );
}
