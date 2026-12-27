import { describe, expect, test } from 'vitest';
import { countFittingItems } from './bookmarks-bar.overflow';

describe('countFittingItems', () => {
  test('fits everything without reserving room for the overflow button', () => {
    expect(countFittingItems([50, 50, 50], 158, 30, 4)).toBe(3);
  });

  test('reserves room for the overflow button when something does not fit', () => {
    expect(countFittingItems([50, 50, 50], 157, 30, 4)).toBe(2);
    expect(countFittingItems([50, 50, 50], 137, 30, 4)).toBe(1);
  });

  test('can leave every item in the overflow menu', () => {
    expect(countFittingItems([50, 50], 40, 30, 4)).toBe(0);
  });
});
