import { Browser, notification, Window } from '@/core';
import { t } from '~/i18n';
import { createHandler, windowChecker, internalPageChecker, modalChecker } from '@/utils';
import { EBookmarkType, IBookmark, IWinDesConTab } from '~/types';
import { clipboard } from 'electron';
import { setupBookmarksImportIPC } from './import';

export function setupBookmarksIPC(browser: Browser) {
  setupBookmarksImportIPC(browser);

  //--------------------------------------------------------------------------------------
  createHandler<{
    parentFolderId: string;
    newFolderName: string | null;
    entries: { title: string; url: string }[];
    win: Window;
  }>(
    'bookmarks:add',
    'handle',
    browser,
    [windowChecker, modalChecker],
    async ({ parentFolderId, newFolderName, entries }) => {
      browser.bookmarks.add(parentFolderId, newFolderName, entries);
      notification(t('notifications:bookmarkAdded.title'), t('notifications:bookmarkAdded.body'));
      browser.invalidateBookmarksMenuCache();
      browser.refreshMainMenu();
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{}>(
    'bookmarks:get',
    'handle',
    browser,
    [internalPageChecker.bind(null, ['bookmarks'])],
    async ({}) => {
      return browser.renderer.bookmarks();
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ bookmarksList: IBookmark[] }>(
    'bookmarks:update',
    'handle',
    browser,
    [internalPageChecker.bind(null, ['bookmarks'])],
    async ({ bookmarksList }) => {
      browser.bookmarks.update(bookmarksList);
      notification(
        t('notifications:bookmarksUpdated.title'),
        t('notifications:bookmarksUpdated.body'),
      );
      browser.invalidateBookmarksMenuCache();
      browser.refreshMainMenu();
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ bookmarkId: string; tabData: IWinDesConTab }>(
    'bookmarks:open',
    'on',
    browser,
    [internalPageChecker.bind(null, ['bookmarks'])],
    async ({ bookmarkId, tabData }) => {
      const bookmark = browser.bookmarks.find(bookmarkId);
      if (bookmark) {
        browser.openURL(bookmark.url, { selectTab: true, targetId: `window-${tabData.window.id}` });
      }
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window }>(
    'bookmarks:get-bar',
    'handle',
    browser,
    [windowChecker],
    async () => {
      return browser.renderer.bookmarksBar();
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ bookmarkId: string; currentTab: boolean; win: Window }>(
    'bookmarks:open-from-bar',
    'on',
    browser,
    [windowChecker],
    async ({ bookmarkId, currentTab, win }) => {
      const bookmark = browser.bookmarks.find(bookmarkId);
      if (bookmark?.type === EBookmarkType.Url) {
        await browser.openURL(bookmark.url, {
          selectTab: true,
          targetId: currentTab ? 'current-tab' : `window-${win.id}`,
        });
      }
    },
  );

  //--------------------------------------------------------------------------------------
  createHandler<{ bookmarkId: string }>(
    'bookmarks:copy-to-clipboard',
    'on',
    browser,
    [internalPageChecker.bind(null, ['bookmarks'])],
    async ({ bookmarkId }) => {
      const bookmark = browser.bookmarks.find(bookmarkId);
      if (bookmark) {
        await clipboard.writeText(bookmark.url);
        notification(t('notifications:urlCopied.title'), bookmark.url);
      }
    },
  );
}
