export interface IPermissionLine {
  key: string;
  params?: Record<string, string>;
}

export interface IPermissionSummary {
  required: IPermissionLine[];
  optional: IPermissionLine[];
}

const MAX_LISTED_HOSTS = 5;

const HOST_SCHEMES = new Set(['*', 'http', 'https', 'ws', 'wss', 'ftp', 'urn']);

const API_MESSAGES: Record<string, string> = {
  history: 'history',
  tabs: 'readHistory',
  webNavigation: 'readHistory',
  sessions: 'readHistory',
  topSites: 'topSites',
  bookmarks: 'bookmarks',
  downloads: 'downloads',
  'downloads.open': 'downloadsOpen',
  clipboardRead: 'clipboardRead',
  clipboardWrite: 'clipboardWrite',
  notifications: 'notifications',
  geolocation: 'geolocation',
  management: 'management',
  nativeMessaging: 'nativeMessaging',
  privacy: 'privacy',
  proxy: 'proxy',
  contentSettings: 'contentSettings',
  declarativeNetRequest: 'declarativeNetRequest',
  debugger: 'debugger',
  desktopCapture: 'desktopCapture',
  tabCapture: 'tabCapture',
  pageCapture: 'pageCapture',
  'identity.email': 'identityEmail',
  readingList: 'readingList',
  favicon: 'favicon',
  tabGroups: 'tabGroups',
  audioCapture: 'audioCapture',
  videoCapture: 'videoCapture',
  ttsEngine: 'ttsEngine',
  'system.storage': 'systemStorage',
};

const SILENT_PERMISSIONS = new Set([
  'action',
  'activeTab',
  'alarms',
  'background',
  'browsingData',
  'commands',
  'contextMenus',
  'cookies',
  'declarativeContent',
  'declarativeNetRequestFeedback',
  'declarativeNetRequestWithHostAccess',
  'dns',
  'fontSettings',
  'gcm',
  'i18n',
  'identity',
  'idle',
  'offscreen',
  'power',
  'printerProvider',
  'runtime',
  'scripting',
  'search',
  'sidePanel',
  'storage',
  'system.cpu',
  'system.display',
  'system.memory',
  'tts',
  'unlimitedStorage',
  'webRequest',
  'webRequestAuthProvider',
  'webRequestBlocking',
]);

export const PERMISSION_MESSAGE_KEYS = [
  'allHosts',
  'host',
  'hostWildcard',
  'manyHosts',
  'unknown',
  ...new Set(Object.values(API_MESSAGES)),
];

type THostAccess = { all: true } | { host: string } | { domain: string };

function strings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.length > 0);
}

function isHostPattern(value: string): boolean {
  return value === '<all_urls>' || value.includes('://');
}

function parseHostPattern(pattern: string): THostAccess | null {
  if (pattern === '<all_urls>') return { all: true };
  const match = pattern.match(/^([^:/]+):\/\/([^/]*)/);
  if (!match || !HOST_SCHEMES.has(match[1])) return null;
  const host = match[2].replace(/:(\d+|\*)$/, '').toLowerCase();
  if (host === '*') return { all: true };
  if (host.startsWith('*.') && host.length > 2) return { domain: host.slice(2) };
  if (!host || host.includes('*')) return null;
  return { host };
}

function contentScriptMatches(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((script) =>
    script && typeof script === 'object' ? strings((script as { matches?: unknown }).matches) : [],
  );
}

function sortedStrings(value: unknown): string[] {
  return [...new Set(strings(value))].sort();
}

function contentScriptScopes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((script) => {
    if (!script || typeof script !== 'object') return [];
    const entry = script as Record<string, unknown>;
    return JSON.stringify([
      sortedStrings(entry.matches),
      sortedStrings(entry.exclude_matches),
      sortedStrings(entry.include_globs),
      sortedStrings(entry.exclude_globs),
      entry.all_frames === true,
      entry.match_about_blank === true,
      entry.match_origin_as_fallback === true,
      entry.world === 'MAIN' ? 'MAIN' : 'ISOLATED',
    ]);
  });
}

function hostLines(patterns: string[]): { all: boolean; lines: IPermissionLine[] } {
  const lines = new Map<string, IPermissionLine>();
  for (const pattern of patterns) {
    const access = parseHostPattern(pattern);
    if (!access) continue;
    if ('all' in access) return { all: true, lines: [{ key: 'allHosts' }] };
    if ('domain' in access) {
      lines.set(`*.${access.domain}`, { key: 'hostWildcard', params: { domain: access.domain } });
    } else {
      lines.set(access.host, { key: 'host', params: { host: access.host } });
    }
  }
  if (lines.size > MAX_LISTED_HOSTS) {
    return { all: false, lines: [{ key: 'manyHosts', params: { count: String(lines.size) } }] };
  }
  return { all: false, lines: [...lines.values()] };
}

function apiLines(permissions: string[]): IPermissionLine[] {
  const lines = new Map<string, IPermissionLine>();
  for (const permission of permissions) {
    if (SILENT_PERMISSIONS.has(permission)) continue;
    const key = API_MESSAGES[permission];
    if (key) {
      lines.set(key, { key });
    } else {
      lines.set(`unknown:${permission}`, { key: 'unknown', params: { name: permission } });
    }
  }
  return [...lines.values()];
}

function lineId(line: IPermissionLine): string {
  return `${line.key}:${JSON.stringify(line.params ?? {})}`;
}

export const MANIFEST_MISMATCH_ERROR = 'Extension manifest does not match the confirmed install';

const GRANT_FIELDS = [
  'permissions',
  'optional_permissions',
  'host_permissions',
  'optional_host_permissions',
];

function sameSet(a: string[], b: string[]): boolean {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((item) => right.has(item));
}

function subset(a: string[], b: string[]): boolean {
  const right = new Set(b);
  return a.every((item) => right.has(item));
}

export function grantsWithin(
  next: Record<string, unknown>,
  current: Record<string, unknown>,
): boolean {
  return (
    next.manifest_version === current.manifest_version &&
    GRANT_FIELDS.every((field) => subset(strings(next[field]), strings(current[field]))) &&
    subset(contentScriptScopes(next.content_scripts), contentScriptScopes(current.content_scripts))
  );
}

export function sameGrants(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  if (a.manifest_version !== b.manifest_version) return false;
  if (!GRANT_FIELDS.every((field) => sameSet(strings(a[field]), strings(b[field])))) return false;
  if (!sameSet(contentScriptScopes(a.content_scripts), contentScriptScopes(b.content_scripts))) {
    return false;
  }
  const left = describePermissions(a);
  const right = describePermissions(b);
  return (
    sameSet(left.required.map(lineId), right.required.map(lineId)) &&
    sameSet(left.optional.map(lineId), right.optional.map(lineId))
  );
}

export function describePermissions(manifest: Record<string, unknown>): IPermissionSummary {
  const permissions = strings(manifest.permissions);
  const optionalPermissions = strings(manifest.optional_permissions);

  const requiredHosts = hostLines([
    ...strings(manifest.host_permissions),
    ...permissions.filter(isHostPattern),
    ...contentScriptMatches(manifest.content_scripts),
  ]);
  const required = [
    ...requiredHosts.lines,
    ...apiLines(permissions.filter((permission) => !isHostPattern(permission))),
  ];

  const optionalHosts = requiredHosts.all
    ? []
    : hostLines([
        ...optionalPermissions.filter(isHostPattern),
        ...strings(manifest.optional_host_permissions),
      ]).lines;
  const requiredIds = new Set(required.map(lineId));
  const optional = [
    ...optionalHosts,
    ...apiLines(optionalPermissions.filter((permission) => !isHostPattern(permission))),
  ].filter((line) => !requiredIds.has(lineId(line)));

  return { required, optional };
}
