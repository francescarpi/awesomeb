import { describe, expect, test, vi } from 'vitest';

vi.mock('@/menu/utils', () => ({
  EIcon: { Divider: 'divider', Vertical: 'vertical', Horizontal: 'horizontal' },
  getIcon: (icon: string) => icon,
}));

import { LayoutVertical } from './vertical';
import { LayoutHorizontal } from './horizontal';

const area = { x: 100, y: 50, width: 1000, height: 800 };

describe('LayoutVertical', () => {
  const layout = new LayoutVertical();

  test('two tabs split the width by the primary size with a gap', () => {
    const sizes = { primary: 30, secondary: 50 };
    expect(layout.calculateBounds(area, 2, 1, sizes)).toEqual({
      x: 100,
      y: 50,
      width: 296,
      height: 800,
    });
    expect(layout.calculateBounds(area, 2, 2, sizes)).toEqual({
      x: 404,
      y: 50,
      width: 696,
      height: 800,
    });
    expect(layout.calculateDividers(area, 2, sizes)).toEqual([
      {
        id: 'primary',
        orientation: 'vertical',
        bounds: { x: 396, y: 50, width: 8, height: 800 },
        start: 100,
        length: 1000,
      },
    ]);
  });

  test('three tabs add a secondary divider between the rows', () => {
    const sizes = { primary: 40, secondary: 25 };
    expect(layout.calculateBounds(area, 3, 1, sizes)).toEqual({
      x: 100,
      y: 50,
      width: 396,
      height: 196,
    });
    expect(layout.calculateBounds(area, 3, 2, sizes)).toEqual({
      x: 504,
      y: 50,
      width: 596,
      height: 196,
    });
    expect(layout.calculateBounds(area, 3, 3, sizes)).toEqual({
      x: 100,
      y: 254,
      width: 1000,
      height: 596,
    });
    expect(layout.calculateDividers(area, 3, sizes)).toEqual([
      {
        id: 'primary',
        orientation: 'vertical',
        bounds: { x: 496, y: 50, width: 8, height: 196 },
        start: 100,
        length: 1000,
      },
      {
        id: 'secondary',
        orientation: 'horizontal',
        bounds: { x: 100, y: 246, width: 1000, height: 8 },
        start: 50,
        length: 800,
      },
    ]);
  });

  test('a single tab has no dividers', () => {
    expect(layout.calculateDividers(area, 1, { primary: 50, secondary: 50 })).toEqual([]);
  });
});

describe('LayoutHorizontal', () => {
  const layout = new LayoutHorizontal();

  test('two tabs split the height by the primary size with a gap', () => {
    const sizes = { primary: 75, secondary: 50 };
    expect(layout.calculateBounds(area, 2, 1, sizes)).toEqual({
      x: 100,
      y: 50,
      width: 1000,
      height: 596,
    });
    expect(layout.calculateBounds(area, 2, 2, sizes)).toEqual({
      x: 100,
      y: 654,
      width: 1000,
      height: 196,
    });
    expect(layout.calculateDividers(area, 2, sizes)).toEqual([
      {
        id: 'primary',
        orientation: 'horizontal',
        bounds: { x: 100, y: 646, width: 1000, height: 8 },
        start: 50,
        length: 800,
      },
    ]);
  });

  test('three tabs add a secondary divider between the columns', () => {
    const sizes = { primary: 50, secondary: 60 };
    expect(layout.calculateBounds(area, 3, 1, sizes)).toEqual({
      x: 100,
      y: 50,
      width: 596,
      height: 396,
    });
    expect(layout.calculateBounds(area, 3, 2, sizes)).toEqual({
      x: 100,
      y: 454,
      width: 596,
      height: 396,
    });
    expect(layout.calculateBounds(area, 3, 3, sizes)).toEqual({
      x: 704,
      y: 50,
      width: 396,
      height: 800,
    });
    expect(layout.calculateDividers(area, 3, sizes)).toEqual([
      {
        id: 'primary',
        orientation: 'horizontal',
        bounds: { x: 100, y: 446, width: 596, height: 8 },
        start: 50,
        length: 800,
      },
      {
        id: 'secondary',
        orientation: 'vertical',
        bounds: { x: 696, y: 50, width: 8, height: 800 },
        start: 100,
        length: 1000,
      },
    ]);
  });
});
