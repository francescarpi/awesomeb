import { describe, expect, test } from 'vitest';
import type { IExtension } from '~/types';
import {
  canAccessCookie,
  canAccessUrl,
  coversOriginPattern,
  hasApiPermission,
  matchesHostPattern,
} from './access';
import { visibleTab } from './tabs';

function extension(permissions: string[], hostPermissions: string[] = []): IExtension {
  return {
    id: 'x',
    manifest: {
      manifest_version: 3,
      name: 'x',
      version: '1',
      permissions,
      host_permissions: hostPermissions,
    },
    manifestPath: '/tmp/x',
    enabled: true,
    source: 'unpacked',
  };
}

describe('matchesHostPattern', () => {
  test.each([
    ['<all_urls>', 'https://a.com/x', true],
    ['<all_urls>', 'awesomeb://settings/', false],
    ['*://*/*', 'http://a.com/', true],
    ['*://*/*', 'file:///etc/hosts', false],
    ['https://*.example.com/*', 'https://mail.example.com/inbox', true],
    ['https://*.example.com/*', 'https://example.com/', true],
    ['https://*.example.com/*', 'https://evilexample.com/', false],
    ['https://*.example.com/*', 'http://mail.example.com/', false],
    ['https://example.com/api/*', 'https://example.com/api/v1?q=1', true],
    ['https://example.com/api/*', 'https://example.com/home', false],
    ['not a pattern', 'https://a.com/', false],
  ])('%s against %s is %s', (pattern, url, expected) => {
    expect(matchesHostPattern(pattern, url)).toBe(expected);
  });
});

describe('extension access', () => {
  test('reads MV2 host patterns from permissions', () => {
    expect(canAccessUrl(extension(['https://a.com/*']), 'https://a.com/x')).toBe(true);
  });

  test('matches cookies by domain whatever their scheme', () => {
    const ext = extension(['cookies'], ['https://*.a.com/*']);

    expect(canAccessCookie(ext, { domain: '.a.com', path: '/' })).toBe(true);
    expect(canAccessCookie(ext, { domain: 'b.com', path: '/' })).toBe(false);
  });
});

describe('visibleTab', () => {
  const tab = {
    id: 1,
    index: 0,
    active: false,
    url: 'https://bank.example.com/account',
    title: 'My account',
    favIconUrl: 'https://bank.example.com/favicon.ico',
  } as chrome.tabs.Tab;

  test('hides the address, title and icon without access', () => {
    const result = visibleTab(extension([]), tab);

    expect(result).not.toHaveProperty('url');
    expect(result).not.toHaveProperty('title');
    expect(result).not.toHaveProperty('favIconUrl');
    expect(result.id).toBe(1);
  });

  test('shows them with the tabs permission', () => {
    expect(visibleTab(extension(['tabs']), tab).url).toBe(tab.url);
  });

  test('shows them for a host the extension can access', () => {
    expect(visibleTab(extension([], ['https://*.example.com/*']), tab).url).toBe(tab.url);
  });

  test('shows the active tab with activeTab only', () => {
    expect(visibleTab(extension(['activeTab']), { ...tab, active: true }).url).toBe(tab.url);
    expect(visibleTab(extension(['activeTab']), tab).url).toBeUndefined();
  });
});

describe('coversOriginPattern', () => {
  test.each([
    ['*://*/*', 'https://cloud.example.com/', true],
    ['*://*/*', 'https://cloud.example.com:8443/nextcloud/', true],
    ['*://*/*', 'http://192.168.1.10:8080/', true],
    ['*://*/*', 'http://[::1]:8080/', true],
    ['*://*/*', '*://*/*', true],
    ['*://*/*', 'file:///etc/', false],
    ['*://*/*', '<all_urls>', false],
    ['<all_urls>', 'https://a.com/', true],
    ['<all_urls>', 'chrome://settings/', false],
    ['https://*.a.com/*', 'https://b.a.com/', true],
    ['https://*.a.com/*', 'https://*.b.a.com/*', true],
    ['https://*.a.com/*', 'https://evila.com/', false],
    ['https://*.a.com/*', 'http://a.com/', false],
    ['https://a.com/*', 'https://*.a.com/*', false],
    ['https://a.com:8443/*', 'https://a.com/', false],
    ['https://a.com/*', 'not a pattern', false],
  ])('%s covers %s is %s', (granted, requested, expected) => {
    expect(coversOriginPattern(granted, requested)).toBe(expected);
  });
});

describe('optional permissions', () => {
  test('count only while the manifest still declares them', () => {
    const ext = { ...extension([]), grantedPermissions: ['history'] };

    expect(hasApiPermission(ext, 'history')).toBe(false);
    ext.manifest.optional_permissions = ['history'];
    expect(hasApiPermission(ext, 'history')).toBe(true);
  });
});
