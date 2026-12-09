import { describe, expect, test } from 'vitest';
import {
  isWebStoreUrl,
  isValidExtensionId,
  toChromeUserAgent,
  withChromeBrand,
  withChromeBrandList,
  rewriteWebStoreHeaders,
  installErrorResult,
  extensionStatus,
  toManagementInfo,
} from './helpers';
import type { IExtension } from '~/types';

const MAC_ELECTRON_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) awesomeb/0.19.8-alpha Chrome/142.0.7444.59 Electron/45.6.1 Safari/537.36';
const MAC_CHROME_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.7444.59 Safari/537.36';

function extension(overrides: Partial<IExtension> = {}): IExtension {
  return {
    id: 'a'.repeat(32),
    manifest: { manifest_version: 3, name: 'Sample', version: '1.2.3', description: 'Desc' },
    manifestPath: '/tmp/ext/manifest.json',
    icon: null,
    enabled: true,
    source: 'webstore',
    ...overrides,
  } as IExtension;
}

describe('isWebStoreUrl', () => {
  test.each([
    'https://chromewebstore.google.com/',
    'https://chromewebstore.google.com/detail/name/abcdefghijklmnopabcdefghijklmnop',
    'https://chrome.google.com/webstore/detail/abc',
    'https://chrome.google.com/webstore',
  ])('accepts %s', (url) => {
    expect(isWebStoreUrl(url)).toBe(true);
  });

  test.each([
    '',
    'not a url',
    'http://chromewebstore.google.com/',
    'https://chromewebstore.google.com.evil.test/',
    'https://evil.test/chromewebstore.google.com',
    'https://chrome.google.com/',
    'https://chrome.google.com/webstorex',
    'https://www.google.com/webstore',
    'https://chromewebstore.google.com:8443/',
  ])('rejects %s', (url) => {
    expect(isWebStoreUrl(url)).toBe(false);
  });
});

describe('isValidExtensionId', () => {
  test('accepts 32 a-p characters', () => {
    expect(isValidExtensionId('abcdefghijklmnopabcdefghijklmnop')).toBe(true);
  });

  test.each(['', 'a'.repeat(31), 'a'.repeat(33), 'q'.repeat(32), 'A'.repeat(32), 42, null])(
    'rejects %s',
    (id) => {
      expect(isValidExtensionId(id)).toBe(false);
    },
  );
});

describe('toChromeUserAgent', () => {
  test('removes the Electron and app tokens', () => {
    expect(toChromeUserAgent(MAC_ELECTRON_UA)).toBe(MAC_CHROME_UA);
  });

  test('keeps a Chrome user agent untouched', () => {
    expect(toChromeUserAgent(MAC_CHROME_UA)).toBe(MAC_CHROME_UA);
  });

  test('handles Windows and Linux platform sections', () => {
    expect(
      toChromeUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) AwesomeB/1.0.0 Chrome/142.0.0.0 Electron/45.6.1 Safari/537.36',
      ),
    ).toBe(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
    );
  });
});

describe('withChromeBrand', () => {
  test('adds the Google Chrome brand with the Chromium version', () => {
    expect(withChromeBrand('"Chromium";v="142", "Not_A Brand";v="99"')).toBe(
      '"Chromium";v="142", "Not_A Brand";v="99", "Google Chrome";v="142"',
    );
  });

  test('does not duplicate an existing Google Chrome brand', () => {
    const header = '"Chromium";v="142", "Google Chrome";v="142"';
    expect(withChromeBrand(header)).toBe(header);
  });

  test('leaves headers without a Chromium brand untouched', () => {
    expect(withChromeBrand('"Other";v="1"')).toBe('"Other";v="1"');
  });
});

describe('withChromeBrandList', () => {
  test('appends Google Chrome with the Chromium version', () => {
    expect(
      withChromeBrandList([
        { brand: 'Chromium', version: '142' },
        { brand: 'Not_A Brand', version: '99' },
      ]),
    ).toEqual([
      { brand: 'Chromium', version: '142' },
      { brand: 'Not_A Brand', version: '99' },
      { brand: 'Google Chrome', version: '142' },
    ]);
  });

  test('keeps lists that already contain Google Chrome or lack Chromium', () => {
    const withChrome = [
      { brand: 'Chromium', version: '142' },
      { brand: 'Google Chrome', version: '142' },
    ];
    expect(withChromeBrandList(withChrome)).toEqual(withChrome);
    expect(withChromeBrandList([{ brand: 'Other', version: '1' }])).toEqual([
      { brand: 'Other', version: '1' },
    ]);
  });
});

describe('rewriteWebStoreHeaders', () => {
  test('rewrites user agent and client hints for store URLs', () => {
    const headers = rewriteWebStoreHeaders('https://chromewebstore.google.com/detail/x', {
      'User-Agent': MAC_ELECTRON_UA,
      'sec-ch-ua': '"Chromium";v="142", "Not_A Brand";v="99"',
      'sec-ch-ua-full-version-list': '"Chromium";v="142.0.7444.59"',
      Accept: 'text/html',
    });
    expect(headers).toEqual({
      'User-Agent': MAC_CHROME_UA,
      'sec-ch-ua': '"Chromium";v="142", "Not_A Brand";v="99", "Google Chrome";v="142"',
      'sec-ch-ua-full-version-list':
        '"Chromium";v="142.0.7444.59", "Google Chrome";v="142.0.7444.59"',
      Accept: 'text/html',
    });
  });

  test('leaves other URLs untouched', () => {
    const original = { 'User-Agent': MAC_ELECTRON_UA, 'sec-ch-ua': '"Chromium";v="142"' };
    const headers = rewriteWebStoreHeaders('https://example.com/', original);
    expect(headers).toEqual(original);
  });
});

describe('installErrorResult', () => {
  test.each([
    ['Extension x is already being installed', 'install_in_progress'],
    ['Extension x is already installed', 'already_installed'],
    ['CRX id mismatch', 'invalid_id'],
    ['Invalid extension id: x', 'invalid_id'],
    ['Invalid extension manifest', 'manifest_error'],
    ['CRX signature is invalid', 'install_error'],
    ['CRX download failed with status 404', 'install_error'],
  ])('maps "%s" to %s', (message, result) => {
    expect(installErrorResult(new Error(message))).toBe(result);
  });

  test('maps non-errors to unknown_error', () => {
    expect(installErrorResult('boom')).toBe('unknown_error');
  });
});

describe('extensionStatus', () => {
  test('maps not installed, enabled and disabled', () => {
    expect(extensionStatus(null)).toBe('installable');
    expect(extensionStatus(extension({ enabled: true }))).toBe('enabled');
    expect(extensionStatus(extension({ enabled: false }))).toBe('disabled');
  });
});

describe('toManagementInfo', () => {
  test('describes a store extension', () => {
    expect(toManagementInfo(extension())).toEqual({
      id: 'a'.repeat(32),
      name: 'Sample',
      shortName: 'Sample',
      description: 'Desc',
      version: '1.2.3',
      enabled: true,
      mayDisable: true,
      mayEnable: true,
      isApp: false,
      type: 'extension',
      installType: 'normal',
      offlineEnabled: false,
      homepageUrl: '',
      optionsUrl: '',
      permissions: [],
      hostPermissions: [],
      icons: [],
    });
  });

  test('marks unpacked extensions as development installs', () => {
    expect(toManagementInfo(extension({ source: 'unpacked', enabled: false }))).toMatchObject({
      installType: 'development',
      enabled: false,
      disabledReason: 'unknown',
    });
  });
});
