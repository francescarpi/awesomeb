import { BrowserWindow, dialog, shell, type IpcMainInvokeEvent } from 'electron';
import log from 'electron-log';
import type { Browser } from '@/core';
import { createHandler, internalPageChecker, welcomeWindowChecker } from '@/utils';
import type { IBookmarksImportResult, IBookmarksImportSource, IWinDesConTab } from '~/types';
import { t } from '~/i18n';
import { detectSources, readHtmlFile, readSource } from './sources';
import type { IImportedBookmarks } from './types';

const scopeLog = log.scope('BookmarksImport');

const FULL_DISK_ACCESS_SETTINGS =
  'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles';

export function setupBookmarksImportIPC(browser: Browser) {
  const checkers = [[internalPageChecker.bind(null, ['bookmarks']), welcomeWindowChecker]];

  async function importFrom(
    read: () => Promise<IImportedBookmarks[]>,
  ): Promise<IBookmarksImportResult> {
    try {
      const added = browser.bookmarks.import(await read());
      if (added > 0) {
        browser.invalidateBookmarksMenuCache();
        browser.refreshMainMenu();
      }
      return { status: 'ok', added };
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      scopeLog.warn('Could not import bookmarks:', code ?? (error as Error).name);
      const denied = process.platform === 'darwin' && (code === 'EPERM' || code === 'EACCES');
      return { status: denied ? 'no-access' : 'error' };
    }
  }

  //--------------------------------------------------------------------------------------
  createHandler<{}>('bookmarks:import-sources', 'handle', browser, checkers, async () => {
    const sources = await detectSources();
    return sources.map(({ id, browser, profile }): IBookmarksImportSource => ({
      id,
      browser,
      profile,
    }));
  });

  //--------------------------------------------------------------------------------------
  createHandler<{ sourceId: string }>(
    'bookmarks:import',
    'handle',
    browser,
    checkers,
    async ({ sourceId }): Promise<IBookmarksImportResult> => {
      const source = (await detectSources()).find(({ id }) => id === sourceId);
      if (!source) return { status: 'error' };
      return await importFrom(() => readSource(source, t('pages:bookmarksImport.mobileFolder')));
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ event: IpcMainInvokeEvent; tabData?: IWinDesConTab }>(
    'bookmarks:import-file',
    'handle',
    browser,
    checkers,
    async ({ event, tabData }): Promise<IBookmarksImportResult> => {
      const parent = tabData?.window.bw ?? BrowserWindow.fromWebContents(event.sender);
      const options: Electron.OpenDialogOptions = {
        properties: ['openFile'],
        filters: [{ name: 'HTML', extensions: ['html', 'htm'] }],
      };
      const { canceled, filePaths } = parent
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options);
      if (canceled || filePaths.length === 0) return { status: 'canceled' };
      return await importFrom(async () => [await readHtmlFile(filePaths[0])]);
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{}>('bookmarks:open-disk-access-settings', 'on', browser, checkers, async () => {
    if (process.platform === 'darwin') await shell.openExternal(FULL_DISK_ACCESS_SETTINGS);
  });
}
