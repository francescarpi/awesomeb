import {
  BOOKMARKS_BAR_ID,
  EBookmarkType,
  OTHER_BOOKMARKS_ID,
  type IBookmark,
  type IFolderBookmark,
} from '~/types';

export interface IBookmarkDrop {
  position: 'into' | 'before' | 'after';
  id: string;
}

export function isPermanentFolder(id: string): boolean {
  return id === BOOKMARKS_BAR_ID || id === OTHER_BOOKMARKS_ID;
}

export function findFolderById(bookmarks: IBookmark[], id: string): IFolderBookmark | null {
  for (const bookmark of bookmarks) {
    if (bookmark.type !== EBookmarkType.Folder) continue;
    const found = bookmark.id === id ? bookmark : findFolderById(bookmark.children, id);
    if (found) return found;
  }
  return null;
}

export function deleteBookmarkInList(bookmarks: IBookmark[], id: string): IBookmark[] {
  return bookmarks
    .filter((bookmark) => bookmark.id !== id)
    .map((bookmark) =>
      bookmark.type === EBookmarkType.Folder
        ? { ...bookmark, children: deleteBookmarkInList(bookmark.children, id) }
        : bookmark,
    );
}

function insertBookmark(
  bookmarks: IBookmark[],
  bookmark: IBookmark,
  { position, id }: IBookmarkDrop,
): IBookmark[] {
  return bookmarks.flatMap((item) => {
    if (item.id === id && position === 'before') return [bookmark, item];
    if (item.id === id && position === 'after') return [item, bookmark];
    if (item.type !== EBookmarkType.Folder) return [item];
    const children =
      item.id === id
        ? [...item.children, bookmark]
        : insertBookmark(item.children, bookmark, { position, id });
    return [{ ...item, children }];
  });
}

function findSiblings(bookmarks: IBookmark[], id: string): IBookmark[] | null {
  if (bookmarks.some((bookmark) => bookmark.id === id)) return bookmarks;
  for (const bookmark of bookmarks) {
    const found =
      bookmark.type === EBookmarkType.Folder ? findSiblings(bookmark.children, id) : null;
    if (found) return found;
  }
  return null;
}

export function canMoveBookmark(
  bookmarks: IBookmark[],
  bookmark: IBookmark,
  { position, id }: IBookmarkDrop,
): boolean {
  if (isPermanentFolder(bookmark.id) || bookmark.id === id) return false;
  if (bookmark.type === EBookmarkType.Folder && findSiblings(bookmark.children, id)) return false;

  if (position === 'into') {
    const folder = findFolderById(bookmarks, id);
    return folder !== null && !folder.children.some((child) => child.id === bookmark.id);
  }

  const siblings = isPermanentFolder(id) ? null : findSiblings(bookmarks, id);
  if (!siblings) return false;
  const index = siblings.findIndex((sibling) => sibling.id === id);
  return siblings[position === 'before' ? index - 1 : index + 1]?.id !== bookmark.id;
}

export function moveBookmark(
  bookmarks: IBookmark[],
  bookmark: IBookmark,
  drop: IBookmarkDrop,
): IBookmark[] {
  return insertBookmark(deleteBookmarkInList(bookmarks, bookmark.id), bookmark, drop);
}
