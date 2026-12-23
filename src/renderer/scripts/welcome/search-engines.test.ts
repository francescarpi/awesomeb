import { describe, expect, test } from 'vitest';
import { isValidSearchEngine, SEARCH_ENGINE_PRESETS } from './search-engines';

describe('search engine presets', () => {
  test.each(SEARCH_ENGINE_PRESETS)('$name is a valid https search engine', ({ name, url }) => {
    expect(isValidSearchEngine(name, url)).toBe(true);
    expect(new URL(url).protocol).toBe('https:');
  });
});

describe('isValidSearchEngine', () => {
  test('rejects an empty name', () => {
    expect(isValidSearchEngine('  ', 'https://moogle.com/?q={query}')).toBe(false);
  });

  test('rejects a URL without the query token', () => {
    expect(isValidSearchEngine('Moogle', 'https://moogle.com/')).toBe(false);
  });

  test('rejects a malformed URL', () => {
    expect(isValidSearchEngine('Moogle', 'moogle {query}')).toBe(false);
  });
});
