import { describe, expect, test } from 'vitest';
import {
  chromeThemeAssetUrl,
  darkColorToCss,
  isThemeExtension,
  parseChromeTheme,
  rgbToCss,
  safeRelativePath,
  sniffImageType,
} from './theme';
import type { IExtension } from '~/types';

function themeExtension(theme: unknown, id = 'abc', version = '1'): IExtension {
  return {
    id,
    manifest: { manifest_version: 2, name: 'Spring Flowers', version, theme },
    manifestPath: '/ext/abc/1',
    icon: null,
    enabled: true,
    source: 'webstore',
  };
}

describe('isThemeExtension', () => {
  test('detects a theme manifest', () => {
    expect(isThemeExtension(themeExtension({ colors: {} }))).toBe(true);
  });

  test('ignores regular extensions and invalid theme values', () => {
    const regular = themeExtension(undefined);
    delete (regular.manifest as Record<string, unknown>).theme;
    expect(isThemeExtension(regular)).toBe(false);
    expect(isThemeExtension(themeExtension('nope'))).toBe(false);
    expect(isThemeExtension(themeExtension([1, 2]))).toBe(false);
  });
});

describe('rgbToCss', () => {
  test('converts rgb and rgba arrays', () => {
    expect(rgbToCss([66, 116, 201])).toBe('rgb(66, 116, 201)');
    expect(rgbToCss([251, 245, 175, 0.89])).toBe('rgba(251, 245, 175, 0.89)');
  });

  test('clamps out of range values', () => {
    expect(rgbToCss([300, -5, 10.6, 2])).toBe('rgba(255, 0, 11, 1)');
  });

  test('rejects invalid values', () => {
    expect(rgbToCss(undefined)).toBeUndefined();
    expect(rgbToCss([1, 2])).toBeUndefined();
    expect(rgbToCss(['1', 2, 3])).toBeUndefined();
  });
});

describe('darkColorToCss', () => {
  test('keeps dark colors', () => {
    expect(darkColorToCss([64, 64, 64])).toBe('rgb(64, 64, 64)');
    expect(darkColorToCss([0, 0, 0, 0.5])).toBe('rgb(0, 0, 0)');
  });

  test('discards light or invalid colors', () => {
    expect(darkColorToCss([220, 220, 220])).toBeUndefined();
    expect(darkColorToCss(undefined)).toBeUndefined();
  });
});

describe('safeRelativePath', () => {
  test('normalises paths inside the extension', () => {
    expect(safeRelativePath('images/bg.png')).toBe('images/bg.png');
    expect(safeRelativePath('./images/../bg.png')).toBe('bg.png');
    expect(safeRelativePath('images\\bg.png')).toBe('images/bg.png');
  });

  test('rejects paths that escape the extension', () => {
    expect(safeRelativePath('../secret.png')).toBeNull();
    expect(safeRelativePath('images/../../secret.png')).toBeNull();
    expect(safeRelativePath('/etc/passwd')).toBeNull();
    expect(safeRelativePath('')).toBeNull();
  });
});

describe('parseChromeTheme', () => {
  test('returns null for regular extensions', () => {
    const regular = themeExtension(undefined);
    delete (regular.manifest as Record<string, unknown>).theme;
    expect(parseChromeTheme(regular)).toBeNull();
  });

  test('prefers the NTP background and maps its alignment', () => {
    const ext = themeExtension({
      images: {
        theme_frame: 'images/theme_frame.png',
        theme_ntp_background: 'images/theme_ntp_background.png',
      },
      colors: { frame: [66, 116, 201], tab_background_text: [64, 64, 64] },
      properties: { ntp_background_alignment: 'bottom' },
    });

    expect(parseChromeTheme(ext)).toEqual({
      extensionId: 'abc',
      name: 'Spring Flowers',
      frameColor: 'rgb(66, 116, 201)',
      shadeColor: 'rgb(64, 64, 64)',
      backgroundImage: 'awesomeb://chrome-theme/abc/images/theme_ntp_background.png?v=1',
      backgroundPosition: 'center bottom',
    });
  });

  test('falls back to the frame image', () => {
    const ext = themeExtension({ images: { theme_frame: 'frame.png' } });
    const theme = parseChromeTheme(ext);
    expect(theme?.backgroundImage).toBe('awesomeb://chrome-theme/abc/frame.png?v=1');
    expect(theme?.backgroundPosition).toBe('center top');
  });

  test('skips images that escape the extension directory', () => {
    const ext = themeExtension({
      images: { theme_ntp_background: '../../evil.png', theme_frame: 'frame.png' },
    });
    expect(parseChromeTheme(ext)?.backgroundImage).toBe(
      'awesomeb://chrome-theme/abc/frame.png?v=1',
    );
  });

  test('a colors-only theme has no background image', () => {
    const theme = parseChromeTheme(themeExtension({ colors: { frame: [0, 0, 0] } }));
    expect(theme?.frameColor).toBe('rgb(0, 0, 0)');
    expect(theme?.backgroundImage).toBeUndefined();
  });

  test('maps combined alignments', () => {
    const ext = themeExtension({
      images: { theme_ntp_background: 'bg.png' },
      properties: { ntp_background_alignment: 'top right' },
    });
    expect(parseChromeTheme(ext)?.backgroundPosition).toBe('right top');
  });
});

describe('parseChromeTheme scale maps', () => {
  test('picks the largest scale of a scale map', () => {
    const ext = themeExtension({
      images: { theme_ntp_background: { '100_percent': 'bg.png', '200_percent': 'bg@2x.png' } },
    });
    expect(parseChromeTheme(ext)?.backgroundImage).toBe(
      'awesomeb://chrome-theme/abc/bg%402x.png?v=1',
    );
  });

  test('keeps the NTP image precedence with scale maps', () => {
    const ext = themeExtension({
      images: { theme_frame: 'frame.png', theme_ntp_background: { '100': 'bg.png' } },
    });
    expect(parseChromeTheme(ext)?.backgroundImage).toBe('awesomeb://chrome-theme/abc/bg.png?v=1');
  });

  test('ignores scale maps without string values', () => {
    const ext = themeExtension({
      images: { theme_ntp_background: { '100': 1 }, theme_frame: 'frame.png' },
    });
    expect(parseChromeTheme(ext)?.backgroundImage).toBe(
      'awesomeb://chrome-theme/abc/frame.png?v=1',
    );
  });
});

describe('sniffImageType', () => {
  test('detects common image formats', () => {
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe('image/png');
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImageType(new Uint8Array(Buffer.from('GIF89a')))).toBe('image/gif');
    expect(sniffImageType(new Uint8Array(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')))).toBe('image/webp');
  });

  test('rejects anything else', () => {
    expect(sniffImageType(new Uint8Array(Buffer.from('<svg></svg>')))).toBeNull();
    expect(
      sniffImageType(new Uint8Array(Buffer.from('<?xml version="1.0"?><svg onload="x()"/>'))),
    ).toBeNull();
    expect(
      sniffImageType(new Uint8Array(Buffer.from('<html><script></script></html>'))),
    ).toBeNull();
    expect(sniffImageType(new Uint8Array([]))).toBeNull();
  });
});

describe('chromeThemeAssetUrl', () => {
  test('encodes path segments and version', () => {
    const ext = themeExtension({}, 'abc', '1.0 beta');
    expect(chromeThemeAssetUrl(ext, 'my images/bg #1.png')).toBe(
      'awesomeb://chrome-theme/abc/my%20images/bg%20%231.png?v=1.0%20beta',
    );
  });
});
