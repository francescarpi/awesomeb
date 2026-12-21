import { describe, expect, test, vi } from 'vitest';
import type { Session } from 'electron';
import { clearSiteData, isWebUrl, siteDataOrigin } from './helpers';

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
