import { describe, expect, test } from 'vitest';
import { detectDeceptiveUrl, hasLookalikeHostname } from './heuristics';

describe('hasLookalikeHostname', () => {
  test.each([
    ['ascii domain', 'apple.com', false],
    ['whole-script cyrillic lookalike on .com', new URL('https://аррӏе.com').hostname, true],
    ['latin mixed with cyrillic', new URL('https://pаypal.com').hostname, true],
    ['latin mixed with greek', new URL('https://gοogle.com').hostname, true],
    ['genuine cyrillic domain on .ru', new URL('https://яндекс.ru').hostname, false],
    ['cyrillic lookalike on a cyrillic ccTLD', new URL('https://аре.ru').hostname, false],
    ['latin IDN with accents', new URL('https://café.com').hostname, false],
    ['cyrillic word that is not a lookalike', new URL('https://привет.com').hostname, false],
    ['numeric label next to a latin IDN', new URL('https://2024.münchen.de').hostname, false],
    ['hyphenated numeric label on .com', new URL('https://123-456.café.com').hostname, false],
  ])('%s', (_name, hostname, expected) => {
    expect(hasLookalikeHostname(hostname)).toBe(expected);
  });
});

describe('detectDeceptiveUrl', () => {
  test('flags credentials that hide the real host', () => {
    expect(detectDeceptiveUrl(new URL('https://paypal.com@evil.example/'))).toBe('deceptive-url');
  });

  test('flags lookalike domains', () => {
    expect(detectDeceptiveUrl(new URL('https://аррӏе.com/login'))).toBe('lookalike-domain');
  });

  test('accepts ordinary URLs', () => {
    expect(detectDeceptiveUrl(new URL('https://example.com/path?q=1'))).toBeNull();
  });
});
