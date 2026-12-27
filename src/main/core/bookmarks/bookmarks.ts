import Store from 'electron-store';
import { userDataPath } from '@/paths';
import { EBookmarkType, IPlainBookmark, type IBookmark, type IBookmarkEntry } from '~/types';
import { BookmarksStoreScheme, type IBookmarks } from './schemes';
import { validateStore } from '@/core/validation';
import { Browser } from '@/core';
import type { BookmarksChangePayload, IBookmarkChanges, IBookmarkInsert } from './types';
import { detachBookmark, editBookmark, insertBookmarks } from './tree';

export type { BookmarksChangePayload };

export class Bookmarks {
  private readonly _store: Store<IBookmarks>;

  constructor(private readonly browser: Browser) {
    const defaults: IBookmarks = { bookmarks: [] };

    BookmarksStoreScheme.parse(defaults);

    this._store = new Store<IBookmarks>({
      name: 'bookmarks',
      cwd: userDataPath(),
      defaults,
    });

    this._store.store = validateStore(
      BookmarksStoreScheme,
      this._store.store,
      'Bookmarks',
      defaults,
    );
  }

  get all(): IBookmark[] {
    const data = this._store.get('bookmarks') || [];
    BookmarksStoreScheme.parse(this._store.store);
    return data;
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
    this._persist(bookmarks, { kind: 'updated', tree: bookmarks, previousTree });
  }

  insert(parentId: string, item: IBookmarkInsert, index?: number): IBookmark {
    const bookmark: IBookmark =
      item.url === undefined
        ? { ...this._createFolder(item.title), ...(item.id && { id: item.id }) }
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
    this.update(editBookmark(this.all, id, changes));
  }

  move(id: string, parentId: string, index?: number): void {
    const { tree, detached } = detachBookmark(this.all, id);
    if (!detached) {
      throw new Error(`Bookmark not found: ${id}`);
    }
    this._assertFolder(parentId, tree);
    this.update(insertBookmarks(tree, parentId, [detached], index));
  }

  remove(id: string): void {
    this.update(detachBookmark(this.all, id).tree);
  }

  private _assertFolder(parentId: string, tree: IBookmark[] = this.all): void {
    if (parentId !== 'root' && this.find(parentId, tree)?.type !== EBookmarkType.Folder) {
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
    if (parentId !== 'root' && this.find(parentId, bookmarks) === null) {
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
