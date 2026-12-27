import { EBookmarkType, type IBookmark } from '~/types';
import type { IBookmarkChanges } from './types';

function insertAt(nodes: IBookmark[], items: IBookmark[], index?: number): IBookmark[] {
  const position = index ?? nodes.length;
  return [...nodes.slice(0, position), ...items, ...nodes.slice(position)];
}

export function insertBookmarks(
  tree: IBookmark[],
  parentId: string,
  items: IBookmark[],
  index?: number,
): IBookmark[] {
  if (parentId === 'root') {
    return insertAt(tree, items, index);
  }
  return tree.map((node) => {
    if (node.type !== EBookmarkType.Folder) return node;
    return {
      ...node,
      children:
        node.id === parentId
          ? insertAt(node.children, items, index)
          : insertBookmarks(node.children, parentId, items, index),
    };
  });
}

export function detachBookmark(
  tree: IBookmark[],
  id: string,
): { tree: IBookmark[]; detached: IBookmark | null } {
  let detached: IBookmark | null = null;

  const walk = (nodes: IBookmark[]): IBookmark[] =>
    nodes.flatMap((node) => {
      if (node.id === id) {
        detached = node;
        return [];
      }
      return node.type === EBookmarkType.Folder
        ? [{ ...node, children: walk(node.children) }]
        : [node];
    });

  return { tree: walk(tree), detached };
}

export function editBookmark(
  tree: IBookmark[],
  id: string,
  { title, url }: IBookmarkChanges,
): IBookmark[] {
  return tree.map((node) => {
    if (node.type === EBookmarkType.Folder) {
      return {
        ...node,
        title: node.id === id && title !== undefined ? title : node.title,
        children: editBookmark(node.children, id, { title, url }),
      };
    }
    if (node.id !== id) return node;
    return { ...node, title: title ?? node.title, url: url ?? node.url };
  });
}
