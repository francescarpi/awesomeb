import { describe, it, expect } from 'vitest';
import { UI_THEMES } from '~/constants';
import { oklchToHex, uiThemeBackgroundColor } from './ui-theme';

describe('oklchToHex', () => {
  it('converts white and black', () => {
    expect(oklchToHex('oklch(100% 0 0)')).toBe('#ffffff');
    expect(oklchToHex('oklch(0% 0 0)')).toBe('#000000');
  });

  it('converts a chromatic color', () => {
    expect(oklchToHex('oklch(62.8% 0.2577 29.23)')).toBe('#ff0000');
  });

  it('accepts lightness without percent', () => {
    expect(oklchToHex('oklch(1 0 0)')).toBe('#ffffff');
  });

  it('returns null for other formats', () => {
    expect(oklchToHex('#123456')).toBeNull();
  });
});

describe('uiThemeBackgroundColor', () => {
  it('returns the base-100 color of a theme', () => {
    expect(uiThemeBackgroundColor('dark')).toBe('#1d232a');
    expect(uiThemeBackgroundColor('light')).toBe('#ffffff');
  });

  it('resolves every ui theme', () => {
    for (const theme of UI_THEMES) {
      expect(uiThemeBackgroundColor(theme)).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('falls back to white for unknown themes', () => {
    expect(uiThemeBackgroundColor('unknown')).toBe('#ffffff');
  });
});
