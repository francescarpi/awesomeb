import type { Session } from 'electron';
import { INTERNAL_PROTOCOL } from '~/constants';

export function isViewSourceUrl(url: string | null): boolean {
  if (!url) {
    return false;
  }
  return url.startsWith('view-source:');
}

export function isWebUrl(url: unknown): url is string {
  if (typeof url !== 'string') {
    return false;
  }
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

export function isInternalUrl(url: string | null | undefined): boolean {
  if (!url) {
    return false;
  }
  return url.startsWith(`${INTERNAL_PROTOCOL}://`);
}

export function siteDataOrigin(url: string | null): string | null {
  if (!isWebUrl(url)) {
    return null;
  }
  return new URL(url).origin;
}

export async function clearSiteData(ses: Session, url: string | null): Promise<boolean> {
  const origin = siteDataOrigin(url);
  if (!origin) {
    return false;
  }
  await ses.clearData({ origins: [origin] });
  return true;
}
