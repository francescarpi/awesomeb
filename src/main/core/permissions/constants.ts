export const ALLOWED_PERMISSIONS: string[] = [
  // Pasive sensors
  'sensors',
  'accelerometer',
  'gyroscope',
  'magnetometer',
  'ambient-light-sensor',

  // Clipboard
  'clipboard-sanitized-write',

  // UI / Media
  'fullscreen',
  'autoplay',

  // Standard web APIs
  'background-sync',
  'background-fetch',
];

export const DISPLAY_CAPTURE_PERMISSION = 'display-capture';

export function permissionKey(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!parsed.host) return null;
  return parsed.protocol === 'https:' ? parsed.host : `${parsed.protocol}//${parsed.host}`;
}
