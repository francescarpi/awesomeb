const VERSION_PART = /^(0|[1-9]\d{0,4})$/;
const MAX_PARTS = 4;
const MAX_PART_VALUE = 65535;

export function parseChromeVersion(version: string): number[] | null {
  const parts = version.split('.');
  if (parts.length > MAX_PARTS) return null;
  if (!parts.every((part) => VERSION_PART.test(part) && Number(part) <= MAX_PART_VALUE)) {
    return null;
  }
  return parts.map(Number);
}

export function compareChromeVersions(a: string, b: string): number | null {
  const left = parseChromeVersion(a);
  const right = parseChromeVersion(b);
  if (!left || !right) return null;
  for (let i = 0; i < MAX_PARTS; i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  return 0;
}
