import Store from 'electron-store';
import { userDataPath } from '@/paths';
import {
  BOOKMARKS_BAR_ID,
  EBookmarkType,
  IPlainBookmark,
  type IBookmark,
  type IBookmarkEntry,
  type IFolderBookmark,
} from '~/types';
import { t } from '~/i18n';
import { BookmarksStoreScheme, type IBookmarks } from './schemes';
import { validateStore } from '@/core/validation';
import { Browser } from '@/core';
import type { BookmarksChangePayload, IBookmarkChanges, IBookmarkInsert } from './types';
import { mergeBookmarks, type IImportedBookmarks } from './import';
import {
  detachBookmark,
  editBookmark,
  insertBookmarks,
  isPermanentFolder,
  withPermanentFolders,
} from './tree';

export type { BookmarksChangePayload };

export class Bookmarks {
  private readonly _store: Store<IBookmarks>;

  constructor(private readonly browser: Browser) {
    const defaults: IBookmarks = { bookmarks: withPermanentFolders([]) };

    BookmarksStoreScheme.parse(defaults);

    this._store = new Store<IBookmarks>({
      name: 'bookmarks',
      cwd: userDataPath(),
      defaults,
    });

    const { bookmarks } = validateStore(
      BookmarksStoreScheme,
      this._store.store,
      'Bookmarks',
      defaults,
    );
    this._store.store = { bookmarks: withPermanentFolders(bookmarks) };
  }

  get all(): IBookmark[] {
    const data = this._store.get('bookmarks') || [];
    BookmarksStoreScheme.parse(this._store.store);
    return data.map((folder) => ({
      ...folder,
      title: t(
        folder.id === BOOKMARKS_BAR_ID
          ? 'pages:bookmarks.bookmarksBar'
          : 'pages:bookmarks.otherBookmarks',
      ),
    }));
  }

  get bar(): IBookmark[] {
    const bar = this.find(BOOKMARKS_BAR_ID);
    return bar?.type === EBookmarkType.Folder ? bar.children : [];
  }

  get plainList(): IPlainBookmark[] {
    return this._generatePlainList();
  }

  find(id: string, bookmarks?: IBookmark[]): IBookmark | null {
    const items = bookmarks ?? this.all;

    for (const item of items) {
      if (item.id === id) return item;
      if (item.type === EBookmarkType.Folder) {
        const found = this.find(id, item.children);
        if (found) return found;
      }
    }
    return null;
  }

  add(folderId: string, newFolder: string | null, entries: IBookmarkEntry[]): IBookmark[] {
    const urlBookmarks = entries.map((entry) => this._createUrlBookmark(entry));
    const toAdd: IBookmark[] = newFolder
      ? [this._createFolder(newFolder, urlBookmarks)]
      : urlBookmarks;

    this._persist(this._insertIntoTree(this.all, folderId, toAdd), {
      kind: 'created',
      parentId: folderId,
      items: toAdd,
    });
    return toAdd;
  }

  addFolder(parentId: string, title: string): IBookmark[] {
    const folder = this._createFolder(title);
    this._persist(this._insertIntoTree(this.all, parentId, [folder]), {
      kind: 'created',
      parentId,
      items: [folder],
    });
    return [folder];
  }

  update(bookmarks: IBookmark[]) {
    const previousTree = this.all;
    BookmarksStoreScheme.parse({ bookmarks });
    const tree = withPermanentFolders(bookmarks);
    this._persist(tree, { kind: 'updated', tree, previousTree });
  }

  import(sources: IImportedBookmarks[]): number {
    const [bar, other] = this.all as IFolderBookmark[];
    let added = 0;
    for (const source of sources) {
      const mergedBar = mergeBookmarks(bar.children, source.bar);
      const mergedOther = mergeBookmarks(other.children, source.other);
      bar.children = mergedBar.bookmarks;
      other.children = mergedOther.bookmarks;
      added += mergedBar.added + mergedOther.added;
    }

    if (added > 0) this.update([bar, other]);
    return added;
  }

  insert(parentId: string, item: IBookmarkInsert, index?: number): IBookmark {
    const bookmark: IBookmark =
      item.url === undefined
        ? this._createFolder(item.title)
        : this._createUrlBookmark({ title: item.title, url: item.url });

    this._assertFolder(parentId);
    this._persist(insertBookmarks(this.all, parentId, [bookmark], index), {
      kind: 'created',
      parentId,
      items: [bookmark],
    });
    return bookmark;
  }

  edit(id: string, changes: IBookmarkChanges): void {
    this._assertEditable(id);
    this.update(editBookmark(this.all, id, changes));
  }

  move(id: string, parentId: string, index?: number): void {
    this._assertEditable(id);
    const { tree, detached } = detachBookmark(this.all, id);
    if (!detached) {
      throw new Error(`Bookmark not found: ${id}`);
    }
    this._assertFolder(parentId, tree);
    this.update(insertBookmarks(tree, parentId, [detached], index));
  }

  remove(id: string): void {
    this._assertEditable(id);
    this.update(detachBookmark(this.all, id).tree);
  }

  private _assertEditable(id: string): void {
    if (isPermanentFolder(id)) {
      throw new Error(`Permanent bookmark folder: ${id}`);
    }
  }

  private _assertFolder(parentId: string, tree: IBookmark[] = this.all): void {
    if (this.find(parentId, tree)?.type !== EBookmarkType.Folder) {
      throw new Error(`Bookmark folder not found: ${parentId}`);
    }
  }

  private _createUrlBookmark(entry: IBookmarkEntry): IBookmark {
    return {
      id: crypto.randomUUID(),
      type: EBookmarkType.Url,
      url: entry.url,
      title: entry.title,
      dateAdded: Date.now(),
    };
  }

  private _createFolder(title: string, children: IBookmark[] = []): IBookmark {
    return {
      id: crypto.randomUUID(),
      type: EBookmarkType.Folder,
      title,
      dateAdded: Date.now(),
      children,
    };
  }

  private _insertIntoTree(
    bookmarks: IBookmark[],
    parentId: string,
    items: IBookmark[],
  ): IBookmark[] {
    if (this.find(parentId, bookmarks) === null) {
      throw new Error(`Bookmark folder not found: ${parentId}`);
    }

    return insertBookmarks(bookmarks, parentId, items);
  }

  private _persist(updatedBookmarks: IBookmark[], payload: BookmarksChangePayload): void {
    BookmarksStoreScheme.parse({ bookmarks: updatedBookmarks });
    this._store.set('bookmarks', updatedBookmarks);
    this.browser.eventsChannel.emit('bookmarks:bookmarks-did-change', payload);
  }

  private _generatePlainList(
    initialBookmarks?: IBookmark[],
    initialUrls?: IPlainBookmark[],
    folderId?: string,
    parentPath: string[] = [],
  ): IPlainBookmark[] {
    const urls = initialUrls || [];
    const bookmarks = initialBookmarks || this.all;

    for (const bookmark of bookmarks) {
      if (bookmark.type === EBookmarkType.Url) {
        urls.push({
          id: bookmark.id,
          name: bookmark.title,
          url: bookmark.url,
          path: parentPath,
          folderId: folderId as string,
        });
      } else {
        this._generatePlainList(bookmark.children, urls, bookmark.id, [
          ...parentPath,
          bookmark.title,
        ]);
      }
    }
    return urls;
  }
}
