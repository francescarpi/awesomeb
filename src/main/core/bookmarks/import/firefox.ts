import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { IImportedBookmarks, IImportedNode } from './types';

const TYPE_URL = 1;
const TYPE_FOLDER = 2;

interface IFirefoxRow {
  id: number;
  guid: string;
  type: number;
  parent: number;
  title: string | null;
  dateAdded: number | null;
  url: string | null;
}

const QUERY = `
  SELECT b.id, b.guid, b.type, b.parent, b.title, b.dateAdded / 1000 AS dateAdded, p.url
  FROM moz_bookmarks b
  LEFT JOIN moz_places p ON p.id = b.fk
  WHERE b.type IN (${TYPE_URL}, ${TYPE_FOLDER})
  ORDER BY b.parent, b.position
`;

function toBookmarks(rows: IFirefoxRow[], mobileTitle: string): IImportedBookmarks {
  const byParent = new Map<number, IFirefoxRow[]>();
  for (const row of rows) {
    byParent.set(row.parent, [...(byParent.get(row.parent) ?? []), row]);
  }

  const childrenOf = (id: number): IImportedNode[] =>
    (byParent.get(id) ?? []).flatMap((row): IImportedNode[] => {
      const title = row.title ?? '';
      const dateAdded = row.dateAdded ?? undefined;
      if (row.type === TYPE_FOLDER) return [{ title, dateAdded, children: childrenOf(row.id) }];
      return row.url ? [{ title, dateAdded, url: row.url }] : [];
    });
  const childrenOfRoot = (guid: string): IImportedNode[] => {
    const root = rows.find((row) => row.guid === guid);
    return root ? childrenOf(root.id) : [];
  };

  return {
    bar: childrenOfRoot('toolbar_____'),
    other: [
      ...childrenOfRoot('menu________'),
      ...childrenOfRoot('unfiled_____'),
      { title: mobileTitle, children: childrenOfRoot('mobile______') },
    ],
  };
}

export async function readFirefoxBookmarks(
  file: string,
  mobileTitle: string,
): Promise<IImportedBookmarks> {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'awesomeb-import-'));
  const copy = path.join(directory, 'places.sqlite');

  try {
    await fs.copyFile(file, copy);
    await fs.copyFile(`${file}-wal`, `${copy}-wal`).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });

    const database = new DatabaseSync(copy);
    try {
      return toBookmarks(database.prepare(QUERY).all() as unknown as IFirefoxRow[], mobileTitle);
    } finally {
      database.close();
    }
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}
