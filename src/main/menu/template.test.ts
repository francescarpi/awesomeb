import { describe, expect, test } from 'vitest';
import type { MenuItemConstructorOptions } from 'electron';
import { sameMenuTemplate } from './template';

const template = (changes: Partial<MenuItemConstructorOptions> = {}) => [
  {
    label: 'File',
    submenu: [{ label: 'Close', enabled: true, accelerator: 'Cmd+W', click: () => {}, ...changes }],
  },
];

describe('sameMenuTemplate', () => {
  test('ignores that the click handlers are new functions', () => {
    expect(sameMenuTemplate(template(), template())).toBe(true);
  });

  test.each([
    { label: 'Other' },
    { enabled: false },
    { accelerator: 'Cmd+Q' },
    { id: 'closed-tab-2' },
    { checked: true },
    { icon: 'other.png' },
    { click: undefined },
  ])('notices a nested change: %o', (changes) => {
    expect(sameMenuTemplate(template(), template(changes))).toBe(false);
  });

  test('notices added, removed and reordered items', () => {
    const [a, b] = [{ label: 'A' }, { label: 'B' }];
    expect(sameMenuTemplate([a], [a, b])).toBe(false);
    expect(sameMenuTemplate([a, b], [a])).toBe(false);
    expect(sameMenuTemplate([a, b], [b, a])).toBe(false);
  });
});
