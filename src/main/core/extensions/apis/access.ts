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

interface IOriginPattern {
  scheme: string;
  host: string;
  port: string;
}

const ALL_URLS_SCHEMES = new Set(['*', 'http', 'https', 'ws', 'wss', 'ftp', 'file']);

function parseOriginPattern(pattern: string): IOriginPattern | null {
  const match = /^([a-z*][a-z\d+.-]*):\/\/([^/]*)(?:\/.*)?$/i.exec(pattern);
  if (!match) return null;
  const [, scheme, authority] = match;
  const [, host, port = '*'] = /^(.*?)(?::(\d+|\*))?$/.exec(authority) ?? [];
  if (!host && scheme !== 'file') return null;
  return { scheme: scheme.toLowerCase(), host: host.toLowerCase(), port };
}

export function coversOriginPattern(granted: string, requested: string): boolean {
  if (granted === requested) return true;
  if (requested === '<all_urls>') return false;

  const target = parseOriginPattern(requested);
  if (!target) return false;
  if (granted === '<all_urls>') return ALL_URLS_SCHEMES.has(target.scheme);

  const source = parseOriginPattern(granted);
  if (!source) return false;

  const sameScheme =
    source.scheme === target.scheme || (source.scheme === '*' && WEB_SCHEMES.has(target.scheme));
  if (!sameScheme) return false;
  if (source.port !== '*' && source.port !== target.port) return false;
  if (source.host === '*' || source.host === target.host) return true;
  if (!source.host.startsWith('*.')) return false;

  const base = source.host.slice(2);
  const host = target.host.replace(/^\*\./, '');
  return host === base || host.endsWith(`.${base}`);
}

export function optionalPermissionsOf(extension: IExtension): string[] {
  const optional = extension.manifest.optional_permissions;
  if (!Array.isArray(optional)) return [];
  return optional.filter((p): p is string => typeof p === 'string' && !isHostPattern(p));
}

export function hostPatternsOf(extension: IExtension): string[] {
  const { permissions = [], host_permissions = [] } = extension.manifest;
  return [...permissions.filter(isHostPattern), ...host_permissions];
}

export function hasApiPermission(extension: IExtension, permission: string): boolean {
  return (
    (extension.manifest.permissions?.includes(permission) ?? false) ||
    ((extension.grantedPermissions?.includes(permission) ?? false) &&
      optionalPermissionsOf(extension).includes(permission))
  );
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
