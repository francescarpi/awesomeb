import type { IBookmark } from '~/types';

export type BookmarksChangePayload =
  | { kind: 'created'; parentId: string; items: IBookmark[] }
  | { kind: 'updated'; tree: IBookmark[]; previousTree: IBookmark[] };

export interface IBookmarkInsert {
  id?: string;
  title: string;
  url?: string;
}

export interface IBookmarkChanges {
  title?: string;
  url?: string;
}
