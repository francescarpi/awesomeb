export enum EBookmarkType {
  Url = 'url',
  Folder = 'folder',
}

export const BOOKMARKS_BAR_ID = '1';
export const OTHER_BOOKMARKS_ID = '2';

export type {
  IBookmark,
  IUrlBookmark,
  IFolderBookmark,
  IPlainBookmark,
} from '@/core/bookmarks/schemes';

export interface IBookmarksBarItem {
  id: string;
  type: EBookmarkType;
  title: string;
  url: string | null;
  favicon: string | null;
}

export interface IBookmarkEntry {
  title: string;
  url: string;
}
