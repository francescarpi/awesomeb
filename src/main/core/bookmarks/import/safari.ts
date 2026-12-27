import { parseBinaryPlist } from './binary-plist';
import type { IImportedBookmarks, IImportedNode } from './types';

const BAR_TITLE = 'BookmarksBar';
const MENU_TITLE = 'BookmarksMenu';
const READING_LIST_TITLE = 'com.apple.ReadingList';

interface ISafariNode {
  Title?: string;
  URLString?: string;
  URIDictionary?: { title?: string };
  Children?: ISafariNode[];
}

function toNodes(nodes: ISafariNode[] = []): IImportedNode[] {
  return nodes.flatMap((node): IImportedNode[] => {
    if (node.URLString) return [{ title: node.URIDictionary?.title ?? '', url: node.URLString }];
    return node.Children ? [{ title: node.Title ?? '', children: toNodes(node.Children) }] : [];
  });
}

export function parseSafariBookmarks(content: Buffer): IImportedBookmarks {
  const { Children: roots = [] } = parseBinaryPlist(content) as ISafariNode;
  const childrenOf = (title: string) => roots.find((node) => node.Title === title)?.Children;

  return {
    bar: toNodes(childrenOf(BAR_TITLE)),
    other: [
      ...toNodes(childrenOf(MENU_TITLE)),
      ...toNodes(
        roots.filter(
          ({ Title }) => ![BAR_TITLE, MENU_TITLE, READING_LIST_TITLE].includes(Title ?? ''),
        ),
      ),
    ],
  };
}
