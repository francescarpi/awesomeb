import type { IImportedBookmarks, IImportedNode } from './types';

const ATTRIBUTES = `(?:"[^"]*"|[^>"])*`;
const TOKENS = new RegExp(
  `<(dl)\\b${ATTRIBUTES}>|<(/dl)>|<(h3|a)\\b(${ATTRIBUTES})>([\\s\\S]*?)</\\3>`,
  'gi',
);
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (match, decimal, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? match;
    const code = decimal ? parseInt(decimal, 10) : parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

function attribute(attributes: string, name: string): string | undefined {
  const value = new RegExp(`(?:^|\\s)${name}="([^"]*)"`, 'i').exec(attributes)?.[1];
  return value === undefined ? undefined : decode(value);
}

export function parseHtmlBookmarks(content: string): IImportedBookmarks {
  const bar: IImportedNode[] = [];
  const other: IImportedNode[] = [];
  const stack: IImportedNode[][] = [];
  let next: IImportedNode[] | null = null;
  let isBookmarksFile = false;

  for (const [, open, close, tag, attributes, text] of content.matchAll(TOKENS)) {
    const current = stack.at(-1) ?? other;

    if (open) {
      isBookmarksFile = true;
      stack.push(next ?? current);
      next = null;
      continue;
    }
    if (close) {
      stack.pop();
      continue;
    }

    const title = decode(text.replace(/<[^>]*>/g, '')).trim();
    const seconds = Number(attribute(attributes, 'ADD_DATE'));
    const dateAdded = seconds > 0 ? seconds * 1000 : undefined;

    if (tag.toLowerCase() === 'a') {
      const url = attribute(attributes, 'HREF');
      if (url) current.push({ title, url, dateAdded });
    } else if (attribute(attributes, 'PERSONAL_TOOLBAR_FOLDER') === 'true') {
      next = bar;
    } else if (attribute(attributes, 'UNFILED_BOOKMARKS_FOLDER') === 'true') {
      next = other;
    } else {
      next = [];
      current.push({ title, dateAdded, children: next });
    }
  }

  if (!isBookmarksFile) throw new Error('Not a bookmarks HTML file');
  return { bar, other };
}
