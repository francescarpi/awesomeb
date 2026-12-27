export function countFittingItems(
  widths: number[],
  available: number,
  overflowWidth: number,
  gap: number,
): number {
  const total = widths.reduce((sum, width) => sum + width, 0) + gap * (widths.length - 1);
  if (total <= available) return widths.length;

  const limit = available - overflowWidth - gap;
  let used = 0;
  for (const [index, width] of widths.entries()) {
    used += width + (index > 0 ? gap : 0);
    if (used > limit) return index;
  }
  return widths.length;
}
