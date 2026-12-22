import { describe, expect, test, vi } from 'vitest';
import type { Session } from 'electron';
import {
  canWebPageOpen,
  clearSiteData,
  isSecurePageUrl,
  isWebUrl,
  siteDataOrigin,
} from './helpers';

describe('isWebUrl', () => {
  test.each(['http://example.com/', 'https://example.com/path?q=1'])('accepts %s', (url) => {
    expect(isWebUrl(url)).toBe(true);
  });

  test.each([
    'file:///etc/hosts',
    'awesomeb://settings/',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'chrome://gpu',
    'view-source:https://example.com',
    'not a url',
    '',
    undefined,
    42,
  ])('rejects %s', (url) => {
    expect(isWebUrl(url)).toBe(false);
  });
});

describe('siteDataOrigin', () => {
  test.each([
    ['https://mail.example.com/inbox?x=1', 'https://mail.example.com'],
    ['http://localhost:3000/', 'http://localhost:3000'],
  ])('returns the origin of %s', (url, origin) => {
    expect(siteDataOrigin(url)).toBe(origin);
  });

  test.each([null, '', 'awesomeb://settings/', 'file:///etc/hosts', 'view-source:https://a.com'])(
    'returns null for %s',
    (url) => {
      expect(siteDataOrigin(url)).toBeNull();
    },
  );
});

describe('clearSiteData', () => {
  test('clears every data type for the tab origin', async () => {
    const clearData = vi.fn().mockResolvedValue(undefined);
    const ses = { clearData } as unknown as Session;

    await expect(clearSiteData(ses, 'https://www.example.com/a/b')).resolves.toBe(true);
    expect(clearData).toHaveBeenCalledWith({ origins: ['https://www.example.com'] });
  });

  test('does nothing for non web urls', async () => {
    const clearData = vi.fn();
    const ses = { clearData } as unknown as Session;

    await expect(clearSiteData(ses, 'awesomeb://settings/')).resolves.toBe(false);
    expect(clearData).not.toHaveBeenCalled();
  });
});

describe('canWebPageOpen', () => {
  const opener = 'https://evil.example.com/';
  const id = 'abcdefghijklmnopabcdefghijklmnop';
  const page = (path: string) => `chrome-extension://${id}/${path}`;
  const none = () => undefined;

  test.each([
    'awesomeb://settings/',
    'awesomeb-ui://app/window/?winId=1',
    'data:text/html,<title>Bank</title>',
    'javascript:alert(1)',
    'not a url',
  ])('refuses %s', (url) => {
    expect(canWebPageOpen(opener, url, none)).toBe(false);
  });

  test.each(['https://example.com/', 'about:blank', 'mailto:a@example.com'])('allows %s', (url) => {
    expect(canWebPageOpen(opener, url, none)).toBe(true);
  });

  test('only allows the web accessible pages of an extension', () => {
    const manifest = () => ({
      web_accessible_resources: [
        { resources: ['public/*.html'], matches: ['https://*.example.com/*'] },
      ],
    });

    expect(canWebPageOpen(opener, page('public/a.html?x=1'), manifest)).toBe(true);
    expect(canWebPageOpen(opener, page('options.html'), manifest)).toBe(false);
    expect(canWebPageOpen('https://other.test/', page('public/a.html'), manifest)).toBe(false);
    expect(canWebPageOpen(opener, page('public/a.html'), none)).toBe(false);
  });

  test('supports the manifest v2 list and the pages of the extension itself', () => {
    const manifest = () => ({ web_accessible_resources: ['/public.html'] });

    expect(canWebPageOpen(opener, page('public.html'), manifest)).toBe(true);
    expect(canWebPageOpen(page('popup.html'), page('options.html'), none)).toBe(true);
  });
});

describe('isSecurePageUrl', () => {
  test.each(['https://example.com/', 'http://localhost:4321/', 'http://127.0.0.1/', null])(
    'treats %s as secure',
    (url) => {
      expect(isSecurePageUrl(url)).toBe(true);
    },
  );

  test.each(['http://example.com/', 'http://127.0.0.1.evil.com/', 'http://localhost.evil.com/'])(
    'treats %s as not secure',
    (url) => {
      expect(isSecurePageUrl(url)).toBe(false);
    },
  );
});
