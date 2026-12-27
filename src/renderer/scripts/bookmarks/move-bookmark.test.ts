import { describe, expect, test } from 'vitest';
import {
  BOOKMARKS_BAR_ID,
  EBookmarkType,
  OTHER_BOOKMARKS_ID,
  type IBookmark,
  type IFolderBookmark,
} from '~/types';
import { dropPositions } from './drag-bookmark';
import { canMoveBookmark, moveBookmark, type IBookmarkDrop } from './move-bookmark';

const url = (id: string): IBookmark => ({
  id,
  type: EBookmarkType.Url,
  title: id,
  url: `https://${id}.com/`,
  dateAdded: 1,
});
const folder = (id: string, children: IBookmark[]): IFolderBookmark => ({
  id,
  type: EBookmarkType.Folder,
  title: id,
  children,
  dateAdded: 1,
});

const into = (id: string): IBookmarkDrop => ({ position: 'into', id });
const before = (id: string): IBookmarkDrop => ({ position: 'before', id });
const after = (id: string): IBookmarkDrop => ({ position: 'after', id });

const a = url('a');
const inner = folder('inner', [url('b')]);
const outer = folder('outer', [inner]);
const bar = folder(BOOKMARKS_BAR_ID, [a, outer]);
const tree = [bar, folder(OTHER_BOOKMARKS_ID, [url('c')])];

describe('canMoveBookmark', () => {
  test('allows another folder', () => {
    expect(canMoveBookmark(tree, a, into('inner'))).toBe(true);
    expect(canMoveBookmark(tree, inner, into(OTHER_BOOKMARKS_ID))).toBe(true);
  });

  test('rejects the folder where it already is', () => {
    expect(canMoveBookmark(tree, a, into(BOOKMARKS_BAR_ID))).toBe(false);
  });

  test('rejects a folder into itself or into one of its subfolders', () => {
    expect(canMoveBookmark(tree, outer, into('outer'))).toBe(false);
    expect(canMoveBookmark(tree, outer, into('inner'))).toBe(false);
  });

  test('rejects permanent folders and unknown targets', () => {
    expect(canMoveBookmark(tree, bar, into(OTHER_BOOKMARKS_ID))).toBe(false);
    expect(canMoveBookmark(tree, a, into('missing'))).toBe(false);
  });
});

describe('moveBookmark', () => {
  test('moves a folder with its contents to the end of the target', () => {
    const [newBar, other] = moveBookmark(
      tree,
      outer,
      into(OTHER_BOOKMARKS_ID),
    ) as IFolderBookmark[];

    expect(newBar.children).toEqual([a]);
    expect(other.children).toEqual([url('c'), outer]);
  });

  test('reorders within the same folder', () => {
    const list = [folder(BOOKMARKS_BAR_ID, [url('x'), url('y'), url('z')])];
    const order = (drop: IBookmarkDrop, moved: string) =>
      (moveBookmark(list, url(moved), drop)[0] as IFolderBookmark).children.map(({ id }) => id);

    expect(order(before('x'), 'z')).toEqual(['z', 'x', 'y']);
    expect(order(after('y'), 'x')).toEqual(['y', 'x', 'z']);
  });

  test('places a bookmark next to one of another folder', () => {
    const [newBar] = moveBookmark(tree, url('c'), before('b')) as IFolderBookmark[];

    expect(newBar.children).toEqual([a, folder('outer', [folder('inner', [url('c'), url('b')])])]);
  });
});

describe('reordering rules', () => {
  test('rejects the place where it already is', () => {
    expect(canMoveBookmark(tree, a, before('outer'))).toBe(false);
    expect(canMoveBookmark(tree, a, after('outer'))).toBe(true);
  });

  test('rejects a folder next to its own contents and anything next to a permanent folder', () => {
    expect(canMoveBookmark(tree, outer, after('b'))).toBe(false);
    expect(canMoveBookmark(tree, a, before(OTHER_BOOKMARKS_ID))).toBe(false);
  });

  test('uses the edges of a folder to reorder and its center to move into it', () => {
    const all: IBookmarkDrop['position'][] = ['before', 'into', 'after'];

    expect([0.1, 0.5, 0.9].map((ratio) => dropPositions(ratio, all)[0])).toEqual(all);
    expect([0.4, 0.6].map((ratio) => dropPositions(ratio, ['before', 'after']))).toEqual([
      ['before'],
      ['after'],
    ]);
    expect(dropPositions(0.9, ['before', 'into'])).toEqual(['into']);
  });
});
