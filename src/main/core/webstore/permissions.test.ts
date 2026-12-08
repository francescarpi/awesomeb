import fs from 'fs';
import path from 'path';
import { describe, expect, test } from 'vitest';
import { describePermissions, PERMISSION_MESSAGE_KEYS } from './permissions';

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
