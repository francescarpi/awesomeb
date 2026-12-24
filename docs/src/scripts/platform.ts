export type TDesktopOS = 'mac' | 'linux' | 'windows';

export function detectDesktopOS(): TDesktopOS | null {
  const ua = navigator.userAgent;
  const isIPad = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;

  if (isIPad || /Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return null;
  if (/Mac OS X/i.test(ua)) return 'mac';
  if (/Windows/i.test(ua)) return 'windows';
  if (/Linux|X11/i.test(ua)) return 'linux';
  return null;
}
