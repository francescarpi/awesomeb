import type { IExtension } from '~/types';

const WEB_SCHEMES = new Set(['http', 'https']);

function isHostPattern(value: string): boolean {
  return value === '<all_urls>' || value.includes('://');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

export function matchesHostPattern(pattern: string, url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  const scheme = parsed.protocol.slice(0, -1);
  if (pattern === '<all_urls>') {
    return WEB_SCHEMES.has(scheme) || scheme === 'file' || scheme === 'ws' || scheme === 'wss';
  }

  const match = /^([^:]+):\/\/([^/]*)(\/.*)?$/.exec(pattern);
  if (!match) return false;
  const [, patternScheme, patternHost, patternPath = '/*'] = match;

  if (patternScheme === '*' ? !WEB_SCHEMES.has(scheme) : patternScheme !== scheme) {
    return false;
  }

  const host = parsed.hostname;
  if (patternHost !== '*') {
    const bareHost = patternHost.replace(/:\d+$/, '');
    if (bareHost.startsWith('*.')) {
      const base = bareHost.slice(2);
      if (host !== base && !host.endsWith(`.${base}`)) return false;
    } else if (host !== bareHost) {
      return false;
    }
  }

  const pathRegExp = new RegExp(`^${patternPath.split('*').map(escapeRegExp).join('.*')}$`);
  return pathRegExp.test(`${parsed.pathname}${parsed.search}`);
}

export function hostPatternsOf(extension: IExtension): string[] {
  const { permissions = [], host_permissions = [] } = extension.manifest;
  return [...permissions.filter(isHostPattern), ...host_permissions];
}

export function hasApiPermission(extension: IExtension, permission: string): boolean {
  return extension.manifest.permissions?.includes(permission) ?? false;
}

export function canAccessUrl(extension: IExtension, url: string | null | undefined): boolean {
  if (!url) return false;
  return hostPatternsOf(extension).some((pattern) => matchesHostPattern(pattern, url));
}

export function canAccessCookie(
  extension: IExtension,
  cookie: { domain?: string; path?: string },
): boolean {
  const domain = (cookie.domain ?? '').replace(/^\./, '');
  if (!domain) return false;
  const path = cookie.path || '/';
  return ['https', 'http'].some((scheme) =>
    canAccessUrl(extension, `${scheme}://${domain}${path}`),
  );
}
