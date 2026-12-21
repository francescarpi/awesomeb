import { describe, expect, test } from 'vitest';
import { isWebUrl } from './helpers';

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
