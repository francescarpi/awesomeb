import { ipcMain } from 'electron';
import type { WebStore } from './webstore';

export function setupWebStoreIPC(webstore: WebStore) {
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
}
