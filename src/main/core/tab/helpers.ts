import type { Session } from 'electron';
import { isWebAccessible } from '@/core/extensions/web-accessible';
import { INTERNAL_PROTOCOL, UI_PROTOCOL } from '~/constants';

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

const BLOCKED_OPEN_PROTOCOLS = new Set([
  `${INTERNAL_PROTOCOL}:`,
  `${UI_PROTOCOL}:`,
  'data:',
  'javascript:',
]);

export function canWebPageOpen(
  openerUrl: string,
  url: string,
  getManifest: (extensionId: string) => Record<string, unknown> | undefined,
): boolean {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return false;
  }

  if (BLOCKED_OPEN_PROTOCOLS.has(target.protocol)) return false;
  if (target.protocol !== 'chrome-extension:') return true;
  if (openerUrl.startsWith(`chrome-extension://${target.host}/`)) return true;

  return isWebAccessible(getManifest(target.host), openerUrl, target.pathname);
}

export function isSecurePageUrl(url: string | null): boolean {
  if (!url) return true;
  try {
    const { protocol, hostname } = new URL(url);
    return protocol !== 'http:' || isLoopbackHost(hostname);
  } catch {
    return true;
  }
}

export function hostOf(url: string | null): string {
  try {
    return new URL(url ?? '').host;
  } catch {
    return '';
  }
}

function isLoopbackHost(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '[::1]' ||
    /^127(\.\d{1,3}){3}$/.test(hostname)
  );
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
