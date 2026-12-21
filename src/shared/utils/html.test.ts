import { describe, expect, test } from 'vitest';
import { escapeHtml } from './html';

describe('escapeHtml', () => {
  test('escapes the characters that can open markup or attributes', () => {
    expect(escapeHtml(`<img src=x onerror="a('b')">&`)).toBe(
      '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;',
    );
  });

  test('returns an empty string for missing values', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
  });

  test('leaves plain text alone', () => {
    expect(escapeHtml('https://example.com/path?q=1')).toBe('https://example.com/path?q=1');
  });
});
