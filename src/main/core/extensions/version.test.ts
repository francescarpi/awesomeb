import { describe, expect, test } from 'vitest';
import { compareChromeVersions, parseChromeVersion } from './version';

describe('parseChromeVersion', () => {
  test.each([
    ['1', [1]],
    ['1.2', [1, 2]],
    ['1.2.3.4', [1, 2, 3, 4]],
    ['0.0.0.65535', [0, 0, 0, 65535]],
  ])('%s is valid', (version, parts) => {
    expect(parseChromeVersion(version)).toEqual(parts);
  });

  test.each(['', '1.2.3.4.5', '01.0', '1.65536', '1..0', 'v1', '1.0-beta', ' 1.0', '-1', '1.'])(
    '%s is invalid',
    (version) => {
      expect(parseChromeVersion(version)).toBeNull();
    },
  );
});

describe('compareChromeVersions', () => {
  test.each([
    ['1.10', '1.2', 1],
    ['1.2', '1.10', -1],
    ['1.0', '1.0.0', 0],
    ['1.0.0.0', '1', 0],
    ['1.2.3.5', '1.2.3.4', 1],
    ['2', '1.9.9.9', 1],
    ['1.0.0.1', '1.0.1', -1],
  ])('%s vs %s is %i', (a, b, expected) => {
    expect(compareChromeVersions(a, b)).toBe(expected);
  });

  test.each([
    ['1.0', 'x'],
    ['1.0.0.0.0', '1.0'],
    ['', '1'],
  ])('%s vs %s cannot be compared', (a, b) => {
    expect(compareChromeVersions(a, b)).toBeNull();
  });
});
