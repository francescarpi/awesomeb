import type { MenuItemConstructorOptions } from 'electron';

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return sameMenuTemplate(a, b);
  }
  return a === b;
}

function sameItem(a: MenuItemConstructorOptions, b: MenuItemConstructorOptions): boolean {
  if (a === b) return true;

  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (key === 'click') {
      if (!a.click !== !b.click) return false;
      continue;
    }
    if (!sameValue(a[key], b[key])) return false;
  }
  return true;
}

export function sameMenuTemplate(
  a: MenuItemConstructorOptions[],
  b: MenuItemConstructorOptions[],
): boolean {
  return a.length === b.length && a.every((item, index) => sameItem(item, b[index]));
}
