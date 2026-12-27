import { Menu } from 'electron';
import type { Browser, Window } from '@/core';
import { EBookmarkType, type IBookmark } from '~/types';
import { t } from '~/i18n';
import { bookmarkSubMenu } from './main';

export interface IBookmarksBarMenuParams {
  folderId?: string;
  fromIndex?: number;
}

function menuBookmarks(
  browser: Browser,
  { folderId, fromIndex = 0 }: IBookmarksBarMenuParams,
): IBookmark[] {
  if (folderId === undefined) {
    return browser.bookmarks.bar.slice(fromIndex);
  }
  const folder = browser.bookmarks.find(folderId);
  return folder?.type === EBookmarkType.Folder ? folder.children : [];
}

export async function bookmarksBarMenu(
  browser: Browser,
  window: Window,
  params: IBookmarksBarMenuParams,
): Promise<Menu> {
  const items = await bookmarkSubMenu(browser, window, menuBookmarks(browser, params));
  return Menu.buildFromTemplate(
    items.length > 0 ? items : [{ label: t('pages:bookmarks.emptyFolder'), enabled: false }],
  );
}
