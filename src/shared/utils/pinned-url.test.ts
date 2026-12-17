import { describe, expect, test } from 'vitest';
import { parsePinnedUrl } from './pinned-url';

describe('parsePinnedUrl', () => {
  test.each([
    ['https://example.com/inbox?a=1#top', 'https://example.com/inbox?a=1#top'],
    ['  http://example.com  ', 'http://example.com/'],
    ['example.com/inbox', 'https://example.com/inbox'],
    ['example.com:8443/inbox', 'https://example.com:8443/inbox'],
    ['localhost:3000/app', 'http://localhost:3000/app'],
    ['127.0.0.1', 'http://127.0.0.1/'],
    ['localhost.example.com', 'https://localhost.example.com/'],
    ['file:///tmp/index.html', 'file:///tmp/index.html'],
  ])('accepts %s', (value, expected) => {
    expect(parsePinnedUrl(value)).toBe(expected);
  });

  test.each([
    null,
    undefined,
    '',
    '   ',
    'two words',
    'about:blank',
    'javascript:alert(1)',
    'view-source:https://example.com',
    'awesomeb://settings',
    'chrome-extension://abc/page.html',
  ])('rejects %s', (value) => {
    expect(parsePinnedUrl(value)).toBeNull();
  });
});
