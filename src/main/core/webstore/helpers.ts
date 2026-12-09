import type { IExtension } from '~/types';
import { MANIFEST_MISMATCH_ERROR } from './permissions';

export const WEBSTORE_URL_PATTERNS = [
  'https://chromewebstore.google.com/*',
  'https://chrome.google.com/webstore*',
];

export const WEBSTORE_EVENT_CHANNEL = 'webstore:management-event';

export function uninstallTargetChangedError(id: string): string {
  return `Extension ${id} changed before it could be uninstalled`;
}

export function toggleTargetChangedError(id: string): string {
  return `Extension ${id} changed before it could be enabled or disabled`;
}

export type TWebStoreResult =
  | ''
  | 'success'
  | 'user_gesture_required'
  | 'unknown_error'
  | 'feature_disabled'
  | 'unsupported_extension_type'
  | 'missing_dependencies'
  | 'install_error'
  | 'user_cancelled'
  | 'invalid_id'
  | 'blacklisted'
  | 'blocked_by_policy'
  | 'install_in_progress'
  | 'launch_in_progress'
  | 'manifest_error'
  | 'icon_error'
  | 'invalid_icon_url'
  | 'already_installed'
  | 'blocked_for_child_account';

export type TExtensionInstallStatus = 'installable' | 'enabled' | 'disabled';

export interface IBrandVersion {
  brand: string;
  version: string;
}

const CHROME_TOKENS = new Set(['Mozilla', 'AppleWebKit', 'Chrome', 'Safari', 'Mobile']);
const CHROME_BRAND = 'Google Chrome';

export function isWebStoreUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.port !== '') return false;
  if (parsed.hostname === 'chromewebstore.google.com') return true;
  return (
    parsed.hostname === 'chrome.google.com' &&
    (parsed.pathname === '/webstore' || parsed.pathname.startsWith('/webstore/'))
  );
}

export function isValidExtensionId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-p]{32}$/.test(id);
}

export function toChromeUserAgent(userAgent: string): string {
  return userAgent
    .replace(/(^|\s)([^\s()/]+)\/[^\s()]+/g, (token, _space, name) =>
      CHROME_TOKENS.has(name) ? token : '',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function withChromeBrand(header: string): string {
  if (header.includes(`"${CHROME_BRAND}"`)) return header;
  const chromium = header.match(/"Chromium";v="([^"]+)"/);
  if (!chromium) return header;
  return `${header}, "${CHROME_BRAND}";v="${chromium[1]}"`;
}

export function withChromeBrandList(brands: IBrandVersion[]): IBrandVersion[] {
  if (brands.some((b) => b.brand === CHROME_BRAND)) return brands;
  const chromium = brands.find((b) => b.brand === 'Chromium');
  if (!chromium) return brands;
  return [...brands, { brand: CHROME_BRAND, version: chromium.version }];
}

export function rewriteWebStoreHeaders(
  url: string,
  headers: Record<string, string>,
): Record<string, string> {
  if (!isWebStoreUrl(url)) return headers;
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase();
    if (lower === 'user-agent') {
      result[name] = toChromeUserAgent(value);
    } else if (lower === 'sec-ch-ua' || lower === 'sec-ch-ua-full-version-list') {
      result[name] = withChromeBrand(value);
    } else {
      result[name] = value;
    }
  }
  return result;
}

export function installErrorResult(error: unknown): TWebStoreResult {
  if (!(error instanceof Error)) return 'unknown_error';
  const message = error.message;
  if (message.includes('already being installed')) return 'install_in_progress';
  if (message.endsWith(' is already installed')) return 'already_installed';
  if (message === 'CRX id mismatch' || message.startsWith('Invalid extension id')) {
    return 'invalid_id';
  }
  if (message === 'Invalid extension manifest' || message === MANIFEST_MISMATCH_ERROR) {
    return 'manifest_error';
  }
  return 'install_error';
}

export function extensionStatus(extension: IExtension | null): TExtensionInstallStatus {
  if (!extension) return 'installable';
  return extension.enabled ? 'enabled' : 'disabled';
}

export function toManagementInfo(extension: IExtension) {
  const { manifest } = extension;
  return {
    id: extension.id,
    name: manifest.name,
    shortName: typeof manifest.short_name === 'string' ? manifest.short_name : manifest.name,
    description: manifest.description ?? '',
    version: manifest.version,
    enabled: extension.enabled,
    ...(extension.enabled ? {} : { disabledReason: 'unknown' }),
    mayDisable: true,
    mayEnable: true,
    isApp: false,
    type: 'extension',
    installType: extension.source === 'webstore' ? 'normal' : 'development',
    offlineEnabled: false,
    homepageUrl: manifest.homepage_url ?? '',
    optionsUrl: '',
    permissions: manifest.permissions ?? [],
    hostPermissions: manifest.host_permissions ?? [],
    icons: [],
  };
}

export function isCrossDocumentNavigation(details: unknown): boolean {
  if (!details || typeof details !== 'object') return false;
  const { isMainFrame, isSameDocument } = details as {
    isMainFrame?: unknown;
    isSameDocument?: unknown;
  };
  return isMainFrame === true && isSameDocument !== true;
}
