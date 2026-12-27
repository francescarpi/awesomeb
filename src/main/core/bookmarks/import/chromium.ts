import type { IImportedBookmarks, IImportedNode } from './types';

const WINDOWS_EPOCH_OFFSET_MS = 11644473600000;

interface IChromiumNode {
  type?: string;
  name?: string;
  url?: string;
  date_added?: string;
  children?: IChromiumNode[];
}

interface IChromiumBookmarks {
  roots?: Partial<Record<'bookmark_bar' | 'other' | 'synced', IChromiumNode>>;
}

function toDate(value: string | undefined): number | undefined {
  const date = Math.round(Number(value) / 1000) - WINDOWS_EPOCH_OFFSET_MS;
  return date > 0 ? date : undefined;
}

function toNodes(nodes: IChromiumNode[] = []): IImportedNode[] {
  return nodes.flatMap((node): IImportedNode[] => {
    const title = node.name ?? '';
    const dateAdded = toDate(node.date_added);
    if (node.type === 'folder') return [{ title, dateAdded, children: toNodes(node.children) }];
    return node.url ? [{ title, dateAdded, url: node.url }] : [];
  });
}

export function parseChromiumBookmarks(content: string, mobileTitle: string): IImportedBookmarks {
  const { roots } = JSON.parse(content) as IChromiumBookmarks;
  if (!roots) throw new Error('Not a Chromium bookmarks file');

  return {
    bar: toNodes(roots.bookmark_bar?.children),
    other: [
      ...toNodes(roots.other?.children),
      { title: mobileTitle, children: toNodes(roots.synced?.children) },
    ],
  };
}
