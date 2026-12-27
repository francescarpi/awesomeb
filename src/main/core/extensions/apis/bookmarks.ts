import { Browser, Window } from '@/core';
import { EBookmarkType, type IBookmark, type IExtension } from '~/types';
import type { BookmarksChangePayload } from '@/core/bookmarks/types';
import { t } from '~/i18n';
import { longestIncreasingSubsequence } from './helpers';

type TNode = chrome.bookmarks.BookmarkTreeNode;

interface ILocation {
  node: IBookmark;
  parentId: string;
  index: number;
}

const ROOT_ID = '0';
const BOOKMARKS_BAR_ID = '1';
const OTHER_ID = '2';
const PERMANENT_IDS = new Set([ROOT_ID, BOOKMARKS_BAR_ID, OTHER_ID]);
const FIREFOX_ROOT_ID = 'root________';

function childrenOf(node: IBookmark | null): IBookmark[] | null {
  return node?.type === EBookmarkType.Folder ? node.children : null;
}

function urlOf(node: IBookmark): string | undefined {
  return node.type === EBookmarkType.Url ? node.url : undefined;
}

function assertUrl(url: string): void {
  if (!URL.canParse(url)) {
    throw new Error('Invalid URL.');
  }
}

export class ChromeBookmarks {
  constructor(private readonly browser: Browser) {}

  private toTreeNode(bookmark: IBookmark, parentId: string, index?: number): TNode {
    const children = childrenOf(bookmark);
    return {
      id: bookmark.id,
      title: bookmark.title,
      syncing: false,
      dateAdded: bookmark.dateAdded,
      parentId,
      ...(index !== undefined && { index }),
      ...(children
        ? { children: this.buildTree(children, bookmark.id) }
        : { url: urlOf(bookmark) }),
    };
  }

  private buildTree(bookmarks: IBookmark[], parentId: string): TNode[] {
    return this.visible(bookmarks).map((bk, index) => this.toTreeNode(bk, parentId, index));
  }

  private visible(bookmarks: IBookmark[]): IBookmark[] {
    return bookmarks.filter((bk) => bk.id !== BOOKMARKS_BAR_ID);
  }

  private get tree(): TNode[] {
    const bar = this.browser.bookmarks.find(BOOKMARKS_BAR_ID);
    return [
      {
        id: ROOT_ID,
        syncing: false,
        title: '',
        children: [
          {
            id: BOOKMARKS_BAR_ID,
            index: 0,
            folderType: 'bookmarks-bar',
            parentId: ROOT_ID,
            syncing: false,
            title: t('pages:extensions.bookmarksBar'),
            children: this.buildTree(childrenOf(bar) ?? [], BOOKMARKS_BAR_ID),
          },
          {
            id: OTHER_ID,
            index: 1,
            folderType: 'other',
            parentId: ROOT_ID,
            syncing: false,
            title: t('pages:extensions.otherBookmarks'),
            children: this.buildTree(this.browser.bookmarks.all, OTHER_ID),
          },
        ],
      },
    ];
  }

  private flatten(tree: TNode[]): TNode[] {
    return tree.flatMap((node) => [node, ...this.flatten(node.children ?? [])]);
  }

  private findNode(id: string): TNode {
    const node = this.flatten(this.tree).find((n) => n.id === id);
    if (!node) {
      throw new Error("Can't find bookmark for id.");
    }
    return node;
  }

  private withoutChildren({ children: _children, ...node }: TNode): TNode {
    return node;
  }

  private findParent(id: string): TNode {
    const parent = this.flatten(this.tree).find((n) => n.id === id);
    if (!parent) {
      throw new Error("Can't find parent bookmark for id.");
    }
    if (id === ROOT_ID) {
      throw new Error("Can't modify the root bookmark folders.");
    }
    if (!parent.children) {
      throw new Error('Parameter "parentId" does not specify a folder.');
    }
    return parent;
  }

  private findEditable(id: string): TNode {
    if (PERMANENT_IDS.has(id)) {
      throw new Error("Can't modify the root bookmark folders.");
    }
    return this.findNode(id);
  }

  private storeParentId(parentId: string): string {
    if (parentId === OTHER_ID) return 'root';
    if (parentId === BOOKMARKS_BAR_ID && !this.browser.bookmarks.find(BOOKMARKS_BAR_ID)) {
      this.browser.bookmarks.insert('root', {
        id: BOOKMARKS_BAR_ID,
        title: t('pages:extensions.bookmarksBar'),
      });
    }
    return parentId;
  }

  private storeIndex(parentId: string, index: number, movedId?: string): number {
    const { bookmarks } = this.browser;
    const stored =
      (parentId === 'root' ? null : childrenOf(bookmarks.find(parentId))) ?? bookmarks.all;
    const siblings = stored.filter((bk) => bk.id !== movedId);
    const next = this.visible(siblings)[index];
    return next ? siblings.indexOf(next) : siblings.length;
  }

  private assertIndex(index: number, parent: TNode): void {
    if (!Number.isInteger(index) || index < 0 || index > (parent.children?.length ?? 0)) {
      throw new Error('Index out of bounds.');
    }
  }

  private refreshMenus(): void {
    this.browser.invalidateBookmarksMenuCache();
    this.browser.refreshMainMenu();
  }

  async getTree(_window: Window | null, _extension: IExtension): Promise<TNode[]> {
    return this.tree;
  }

  async getSubTree(_window: Window | null, _extension: IExtension, id: string): Promise<TNode[]> {
    return [this.findNode(id)];
  }

  async getChildren(_window: Window | null, _extension: IExtension, id: string): Promise<TNode[]> {
    return (this.findNode(id).children ?? []).map((node) => this.withoutChildren(node));
  }

  async getRecent(
    _window: Window | null,
    _extension: IExtension,
    numberOfItems: number,
  ): Promise<TNode[]> {
    return this.flatten(this.tree)
      .filter((node) => node.url !== undefined)
      .sort((a, b) => (b.dateAdded ?? 0) - (a.dateAdded ?? 0))
      .slice(0, numberOfItems);
  }

  async get(
    _window: Window | null,
    _extension: IExtension,
    idOrIdList?: string | [string, ...string[]] | null,
  ): Promise<TNode[]> {
    const nodes = this.flatten(this.tree).map((node) => this.withoutChildren(node));
    if (idOrIdList == null) {
      return nodes;
    }

    const byId = new Map(nodes.map((node) => [node.id, node]));
    return [idOrIdList].flat().map((id) => {
      const node = byId.get(id === FIREFOX_ROOT_ID ? ROOT_ID : id);
      if (!node) {
        throw new Error("Can't find bookmark for id.");
      }
      return node;
    });
  }

  async search(
    _window: Window | null,
    _extension: IExtension,
    query: string | { query?: string; url?: string; title?: string },
  ): Promise<TNode[]> {
    const { query: text, url, title } = typeof query === 'string' ? { query } : query;
    const words = (text ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const target = url !== undefined && URL.canParse(url) ? new URL(url).href : url;

    return this.flatten(this.tree)
      .filter((node) => !PERMANENT_IDS.has(node.id))
      .filter((node) => {
        if (title !== undefined && node.title !== title) return false;
        if (target !== undefined) {
          if (node.url === undefined) return false;
          const href = URL.canParse(node.url) ? new URL(node.url).href : node.url;
          if (href !== target) return false;
        }
        const haystack = `${node.title} ${node.url ?? ''}`.toLowerCase();
        return words.every((word) => haystack.includes(word));
      })
      .map((node) => this.withoutChildren(node));
  }

  async create(
    _window: Window | null,
    _extension: IExtension,
    bookmark: chrome.bookmarks.CreateDetails,
  ): Promise<TNode> {
    const { title = '', url } = bookmark;
    const parent = this.findParent(bookmark.parentId ?? OTHER_ID);
    const index = bookmark.index ?? parent.children!.length;
    this.assertIndex(index, parent);
    if (url != null) assertUrl(url);

    const parentId = this.storeParentId(parent.id);
    const created = this.browser.bookmarks.insert(
      parentId,
      { title, url: url ?? undefined },
      this.storeIndex(parentId, index),
    );
    this.refreshMenus();

    return this.toTreeNode(created, parent.id, index);
  }

  async update(
    _window: Window | null,
    _extension: IExtension,
    id: string,
    changes: chrome.bookmarks.UpdateChanges,
  ): Promise<TNode> {
    const node = this.findEditable(id);
    const url = node.url === undefined ? undefined : (changes.url ?? undefined);
    if (url !== undefined) assertUrl(url);

    this.browser.bookmarks.edit(id, { title: changes.title ?? undefined, url });
    this.refreshMenus();

    return this.withoutChildren(this.findNode(id));
  }

  async move(
    _window: Window | null,
    _extension: IExtension,
    id: string,
    destination: chrome.bookmarks.MoveDestination,
  ): Promise<TNode> {
    const node = this.findEditable(id);
    const parent = this.findParent(destination.parentId ?? node.parentId!);
    if (this.flatten([node]).some((n) => n.id === parent.id)) {
      throw new Error("Can't move a folder to itself or its descendant.");
    }

    const sameParent = parent.id === node.parentId;
    let index = destination.index ?? parent.children!.length;
    this.assertIndex(index, parent);
    if (sameParent && index > node.index!) index -= 1;

    if (!sameParent || index !== node.index) {
      const parentId = this.storeParentId(parent.id);
      this.browser.bookmarks.move(id, parentId, this.storeIndex(parentId, index, id));
      this.refreshMenus();
    }

    return this.withoutChildren(this.findNode(id));
  }

  async remove(_window: Window | null, _extension: IExtension, id: string): Promise<void> {
    if (this.findEditable(id).children?.length) {
      throw new Error("Can't remove non-empty folder (use recursive to force).");
    }
    this.browser.bookmarks.remove(id);
    this.refreshMenus();
  }

  async removeTree(_window: Window | null, _extension: IExtension, id: string): Promise<void> {
    this.findEditable(id);
    this.browser.bookmarks.remove(id);
    this.refreshMenus();
  }

  notifyChanged(payload: BookmarksChangePayload): void {
    if (payload.kind === 'created') {
      const parentId = payload.parentId === 'root' ? OTHER_ID : payload.parentId;
      const locations = this._locate(this.browser.bookmarks.all);

      for (const item of this.visible(payload.items)) {
        const bookmark = this.toTreeNode(item, parentId, locations.get(item.id)?.index);
        this.emit('bookmarks.onCreated', { id: item.id, bookmark });
      }
      return;
    }

    const before = this._locate(payload.previousTree);
    const after = this._locate(payload.tree);

    for (const [id, { node, parentId, index }] of after) {
      const previous = before.get(id);
      if (!previous) {
        this.emit('bookmarks.onCreated', { id, bookmark: this.toTreeNode(node, parentId, index) });
        continue;
      }
      const url = urlOf(node);
      if (node.title !== previous.node.title || url !== urlOf(previous.node)) {
        this.emit('bookmarks.onChanged', {
          id,
          changeInfo: { title: node.title, ...(url !== undefined && { url }) },
        });
      }
    }

    for (const id of this._moved(before, after)) {
      const { parentId, index } = after.get(id)!;
      const { parentId: oldParentId, index: oldIndex } = before.get(id)!;
      this.emit('bookmarks.onMoved', { id, moveInfo: { parentId, index, oldParentId, oldIndex } });
    }

    for (const [id, { node, parentId, index }] of before) {
      if (after.has(id)) continue;
      this.emit('bookmarks.onRemoved', {
        id,
        removeInfo: { parentId, index, node: this.toTreeNode(node, parentId) },
      });
    }
  }

  private _locate(tree: IBookmark[]): Map<string, ILocation> {
    const locations = new Map<string, ILocation>();
    const walk = (nodes: IBookmark[], parentId: string): void => {
      this.visible(nodes).forEach((node, index) => {
        locations.set(node.id, { node, parentId, index });
      });
      for (const node of nodes) {
        walk(childrenOf(node) ?? [], node.id);
      }
    };
    walk(tree, OTHER_ID);
    return locations;
  }

  private _moved(before: Map<string, ILocation>, after: Map<string, ILocation>): string[] {
    const moved: string[] = [];
    const siblings = new Map<string, string[]>();

    for (const [id, { parentId }] of after) {
      const previous = before.get(id);
      if (!previous) continue;
      if (previous.parentId !== parentId) {
        moved.push(id);
        continue;
      }
      const ids = siblings.get(parentId) ?? [];
      ids.push(id);
      siblings.set(parentId, ids);
    }

    for (const ids of siblings.values()) {
      const kept = longestIncreasingSubsequence(ids.map((id) => before.get(id)!.index));
      moved.push(...ids.filter((_id, position) => !kept.has(position)));
    }
    return moved;
  }

  private emit(eventName: string, params: object): void {
    this.browser.extensions.chrome.events.emit(eventName, params, { permission: 'bookmarks' });
  }
}
