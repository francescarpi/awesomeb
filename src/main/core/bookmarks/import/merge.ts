import { EBookmarkType, type IBookmark } from '~/types';
import type { IImportedNode } from './types';

const SUPPORTED_PROTOCOLS = ['http:', 'https:', 'file:', 'ftp:'];

function isSupported(url: string): boolean {
  return URL.canParse(url) && SUPPORTED_PROTOCOLS.includes(new URL(url).protocol);
}

export function mergeBookmarks(
  existing: IBookmark[],
  imported: IImportedNode[],
): { bookmarks: IBookmark[]; added: number } {
  const bookmarks = [...existing];
  const existingUrls = new Set(
    existing.flatMap((bookmark) => (bookmark.type === EBookmarkType.Url ? [bookmark.url] : [])),
  );
  const mergedFolders = new Set<string>();
  let added = 0;

  for (const node of imported) {
    const id = crypto.randomUUID();
    const dateAdded = node.dateAdded ?? Date.now();

    if ('url' in node) {
      if (!isSupported(node.url) || existingUrls.has(node.url)) continue;
      const title = node.title || node.url;
      bookmarks.push({ id, type: EBookmarkType.Url, title, url: node.url, dateAdded });
      added++;
      continue;
    }

    const index = existing.findIndex(
      (bookmark) =>
        bookmark.type === EBookmarkType.Folder &&
        bookmark.title === node.title &&
        !mergedFolders.has(bookmark.id),
    );
    const folder = existing[index];
    const merged = mergeBookmarks(
      folder?.type === EBookmarkType.Folder ? folder.children : [],
      node.children,
    );
    added += merged.added;

    if (folder?.type === EBookmarkType.Folder) {
      mergedFolders.add(folder.id);
      bookmarks[index] = { ...folder, children: merged.bookmarks };
    } else if (merged.added > 0) {
      const children = merged.bookmarks;
      bookmarks.push({ id, type: EBookmarkType.Folder, title: node.title, dateAdded, children });
    }
  }

  return { bookmarks, added };
}
