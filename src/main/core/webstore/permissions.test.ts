import fs from 'fs';
import path from 'path';
import { describe, expect, test } from 'vitest';
import {
  describePermissions,
  grantsWithin,
  PERMISSION_MESSAGE_KEYS,
  sameGrants,
} from './permissions';

describe('describePermissions', () => {
  test.each(['en', 'es', 'ca'])('every message has a %s translation', (locale) => {
    const pages = JSON.parse(
      fs.readFileSync(path.resolve('src/shared/i18n/locales', locale, 'pages.json'), 'utf-8'),
    );
    const messages = pages.webstoreInstall.permissions;
    for (const key of PERMISSION_MESSAGE_KEYS) {
      expect(messages[key], key).toEqual(expect.any(String));
    }
    expect(Object.keys(messages).sort()).toEqual([...PERMISSION_MESSAGE_KEYS].sort());
  });

  test('an empty manifest has no permissions', () => {
    expect(describePermissions({})).toEqual({ required: [], optional: [] });
  });

  test.each(['<all_urls>', '*://*/*', 'http://*/*', 'https://*/*', '*://*/'])(
    '%s means all websites',
    (pattern) => {
      expect(describePermissions({ host_permissions: [pattern] }).required).toEqual([
        { key: 'allHosts' },
      ]);
    },
  );

  test('specific hosts are listed once, without ports and lowercased', () => {
    expect(
      describePermissions({
        host_permissions: ['https://Example.com/*', 'http://example.com:8080/api/*'],
        permissions: ['https://*.github.com/*'],
      }).required,
    ).toEqual([
      { key: 'host', params: { host: 'example.com' } },
      { key: 'hostWildcard', params: { domain: 'github.com' } },
    ]);
  });

  test('content script matches count as host access', () => {
    expect(
      describePermissions({
        content_scripts: [
          { matches: ['https://example.com/*'], js: ['a.js'] },
          { matches: ['<all_urls>'], js: ['b.js'] },
        ],
      }).required,
    ).toEqual([{ key: 'allHosts' }]);
  });

  test('all websites replaces specific hosts', () => {
    expect(
      describePermissions({
        host_permissions: ['https://example.com/*', '<all_urls>'],
        content_scripts: [{ matches: ['https://other.com/*'] }],
      }).required,
    ).toEqual([{ key: 'allHosts' }]);
  });

  test('more than five hosts are summarised', () => {
    const hosts = ['a', 'b', 'c', 'd', 'e', 'f'].map((h) => `https://${h}.com/*`);
    expect(describePermissions({ host_permissions: hosts }).required).toEqual([
      { key: 'manyHosts', params: { count: '6' } },
    ]);
  });

  test('file and extension schemes are ignored', () => {
    expect(
      describePermissions({ host_permissions: ['file:///*', 'chrome-extension://abc/*'] }),
    ).toEqual({ required: [], optional: [] });
  });

  test('known API permissions map to messages, duplicates collapse', () => {
    expect(
      describePermissions({
        permissions: ['history', 'tabs', 'webNavigation', 'downloads', 'bookmarks', 'storage'],
      }).required,
    ).toEqual([
      { key: 'history' },
      { key: 'readHistory' },
      { key: 'downloads' },
      { key: 'bookmarks' },
    ]);
  });

  test.each([
    ['clipboardRead', 'clipboardRead'],
    ['clipboardWrite', 'clipboardWrite'],
    ['notifications', 'notifications'],
    ['geolocation', 'geolocation'],
    ['management', 'management'],
    ['nativeMessaging', 'nativeMessaging'],
    ['privacy', 'privacy'],
    ['proxy', 'proxy'],
    ['topSites', 'topSites'],
    ['downloads.open', 'downloadsOpen'],
    ['declarativeNetRequest', 'declarativeNetRequest'],
    ['debugger', 'debugger'],
    ['desktopCapture', 'desktopCapture'],
    ['tabGroups', 'tabGroups'],
  ])('%s → %s', (permission, key) => {
    expect(describePermissions({ permissions: [permission] }).required).toEqual([{ key }]);
  });

  test.each(['storage', 'activeTab', 'alarms', 'contextMenus', 'scripting', 'cookies'])(
    '%s needs no warning',
    (permission) => {
      expect(describePermissions({ permissions: [permission] }).required).toEqual([]);
    },
  );

  test('unknown permissions are listed by name', () => {
    expect(describePermissions({ permissions: ['fancyThing', 'history'] }).required).toEqual([
      { key: 'unknown', params: { name: 'fancyThing' } },
      { key: 'history' },
    ]);
  });

  test('optional permissions are reported separately without repeating required ones', () => {
    expect(
      describePermissions({
        permissions: ['tabs'],
        optional_permissions: ['tabs', 'history', 'https://example.com/*', 'mystery'],
        optional_host_permissions: ['https://other.com/*'],
      }),
    ).toEqual({
      required: [{ key: 'readHistory' }],
      optional: [
        { key: 'host', params: { host: 'example.com' } },
        { key: 'host', params: { host: 'other.com' } },
        { key: 'history' },
        { key: 'unknown', params: { name: 'mystery' } },
      ],
    });
  });

  test('optional hosts are dropped when all websites are already required', () => {
    expect(
      describePermissions({
        host_permissions: ['<all_urls>'],
        optional_host_permissions: ['https://example.com/*'],
      }),
    ).toEqual({ required: [{ key: 'allHosts' }], optional: [] });
  });

  test('ignores malformed values', () => {
    expect(
      describePermissions({
        permissions: [42, null, ''],
        host_permissions: 'https://example.com/*',
        content_scripts: [null, { matches: 'x' }, { matches: [7] }],
      }),
    ).toEqual({ required: [], optional: [] });
  });
});

describe('grantsWithin', () => {
  const current = {
    manifest_version: 3,
    permissions: ['tabs', 'storage'],
    optional_permissions: ['downloads'],
    host_permissions: ['https://a.com/*', 'https://b.com/*'],
    content_scripts: [{ matches: ['https://a.com/*'], js: ['a.js'] }],
  };

  test.each([
    ['identical grants', current],
    [
      'the same grants in a different order',
      {
        manifest_version: 3,
        host_permissions: ['https://b.com/*', 'https://a.com/*'],
        permissions: ['storage', 'tabs'],
        optional_permissions: ['downloads'],
        content_scripts: [{ js: ['b.js'], matches: ['https://a.com/*'] }],
      },
    ],
    ['fewer grants', { manifest_version: 3, permissions: ['storage'] }],
  ])('%s are within the current grants', (_name, next) => {
    expect(grantsWithin(next, current)).toBe(true);
  });

  test.each([
    ['a new API permission', { ...current, permissions: ['tabs', 'storage', 'history'] }],
    ['a new silent permission', { ...current, permissions: ['tabs', 'storage', 'cookies'] }],
    ['a new optional permission', { ...current, optional_permissions: ['downloads', 'tabs'] }],
    ['a new host', { ...current, host_permissions: ['https://a.com/*', 'https://c.com/*'] }],
    ['a new optional host', { ...current, optional_host_permissions: ['https://c.com/*'] }],
    [
      'a broader content script match',
      { ...current, content_scripts: [{ matches: ['<all_urls>'], js: ['a.js'] }] },
    ],
    ['a different manifest version', { ...current, manifest_version: 2 }],
  ])('%s is an escalation', (_name, next) => {
    expect(grantsWithin(next, current)).toBe(false);
  });

  test.each([
    [
      '<all_urls> vs *://*/*',
      { host_permissions: ['*://*/*'] },
      { host_permissions: ['<all_urls>'] },
    ],
    [
      'an added content script',
      {},
      { content_scripts: [{ matches: ['https://a.com/*'], js: ['a.js'] }] },
    ],
    [
      'an optional API made required',
      { optional_permissions: ['history'] },
      { permissions: ['history'] },
    ],
    [
      'an optional host made required',
      { optional_host_permissions: ['https://a.com/*'] },
      { host_permissions: ['https://a.com/*'] },
    ],
    [
      'a host moved from permissions to host_permissions (MV3)',
      { permissions: ['https://a.com/*'] },
      { host_permissions: ['https://a.com/*'] },
    ],
    [
      'a host moved from host_permissions to permissions (MV3)',
      { host_permissions: ['https://a.com/*'] },
      { permissions: ['https://a.com/*'] },
    ],
    [
      'a host moved from permissions to host_permissions (MV2)',
      { manifest_version: 2, permissions: ['https://a.com/*'] },
      { manifest_version: 2, host_permissions: ['https://a.com/*'] },
    ],
    [
      'a host moved from host_permissions to permissions (MV2)',
      { manifest_version: 2, host_permissions: ['https://a.com/*'] },
      { manifest_version: 2, permissions: ['https://a.com/*'] },
    ],
    [
      'a host moved into content script matches',
      { host_permissions: ['https://a.com/*'] },
      { content_scripts: [{ matches: ['https://a.com/*'], js: ['a.js'] }] },
    ],
    ['a manifest_version change', { manifest_version: 2 }, { manifest_version: 3 }],
    [
      'a host differing only in case',
      { host_permissions: ['https://a.com/*'] },
      { host_permissions: ['https://A.com/*'] },
    ],
  ])('%s is neither the same nor within', (_name, currentExtra, nextExtra) => {
    const base = { manifest_version: 3 };
    const before = { ...base, ...currentExtra };
    const after = { ...base, ...nextExtra };
    expect(sameGrants(after, before)).toBe(false);
    expect(grantsWithin(after, before)).toBe(false);
  });
});

describe('content script scope', () => {
  const script = {
    matches: ['https://a.com/*'],
    exclude_matches: ['https://a.com/private/*'],
    js: ['a.js'],
  };
  const other = { matches: ['https://b.com/*'], js: ['b.js'], world: 'ISOLATED' };
  const current = { manifest_version: 3, content_scripts: [script, other] };

  function withScript(changes: Record<string, unknown>) {
    return { manifest_version: 3, content_scripts: [{ ...script, ...changes }, other] };
  }

  test.each([
    ['all_frames added', withScript({ all_frames: true })],
    ['exclude_matches removed', withScript({ exclude_matches: undefined })],
    ['world switched to MAIN', withScript({ world: 'MAIN' })],
    ['match_about_blank added', withScript({ match_about_blank: true })],
    ['match_origin_as_fallback added', withScript({ match_origin_as_fallback: true })],
    ['include_globs added', withScript({ include_globs: ['*a*'] })],
    ['exclude_globs added', withScript({ exclude_globs: ['*b*'] })],
  ])('%s is neither the same nor within', (_name, next) => {
    expect(sameGrants(next, current)).toBe(false);
    expect(grantsWithin(next, current)).toBe(false);
  });

  test('reordered but identical scripts are the same', () => {
    const next = {
      manifest_version: 3,
      content_scripts: [
        { js: ['b.js'], matches: ['https://b.com/*'] },
        {
          all_frames: false,
          exclude_matches: ['https://a.com/private/*'],
          matches: ['https://a.com/*'],
          js: ['a.js'],
        },
      ],
    };
    expect(sameGrants(next, current)).toBe(true);
    expect(grantsWithin(next, current)).toBe(true);
  });

  test('removing a whole content script is within but not the same', () => {
    const next = { manifest_version: 3, content_scripts: [script] };
    expect(sameGrants(next, current)).toBe(false);
    expect(grantsWithin(next, current)).toBe(true);
  });
});
