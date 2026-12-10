import path from 'path';
import { INTERNAL_PROTOCOL } from '~/constants';
import type { IExtension, IExtensionManifest, IChromeTheme } from '~/types';

export const CHROME_THEME_HOST = 'chrome-theme';

type TRgb = [number, number, number] | [number, number, number, number];

interface IManifestTheme {
  images?: Record<string, unknown>;
  colors?: Record<string, unknown>;
  properties?: Record<string, unknown>;
}

const BACKGROUND_IMAGES = ['theme_ntp_background', 'theme_frame'] as const;

const ALIGNMENTS = new Set(['top', 'bottom', 'left', 'right', 'center']);

function manifestTheme(manifest: IExtensionManifest): IManifestTheme | null {
  const theme = (manifest as Record<string, unknown>).theme;
  if (!theme || typeof theme !== 'object' || Array.isArray(theme)) return null;
  return theme as IManifestTheme;
}

export function isThemeExtension(extension: Pick<IExtension, 'manifest'>): boolean {
  return manifestTheme(extension.manifest) !== null;
}

function isRgb(value: unknown): value is TRgb {
  return (
    Array.isArray(value) &&
    (value.length === 3 || value.length === 4) &&
    value.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}

export function rgbToCss(value: unknown): string | undefined {
  if (!isRgb(value)) return undefined;
  const [r, g, b] = value.slice(0, 3).map((n) => Math.min(255, Math.max(0, Math.round(n))));
  if (value.length === 4) {
    const a = Math.min(1, Math.max(0, value[3]));
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  return `rgb(${r}, ${g}, ${b})`;
}

export function darkColorToCss(value: unknown): string | undefined {
  if (!isRgb(value)) return undefined;
  const [r, g, b] = value;
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance < 0.4 ? rgbToCss([r, g, b]) : undefined;
}

export function safeRelativePath(relative: string): string | null {
  if (!relative || path.isAbsolute(relative)) return null;
  const normalized = path.posix.normalize(relative.replace(/\\/g, '/'));
  if (normalized.startsWith('../') || normalized === '..' || normalized.startsWith('/')) {
    return null;
  }
  return normalized;
}

function cssPosition(alignment: unknown): string {
  if (typeof alignment !== 'string') return 'center center';
  const parts = alignment
    .toLowerCase()
    .split(/\s+/)
    .filter((p) => ALIGNMENTS.has(p));
  if (parts.length === 0) return 'center center';
  const horizontal = parts.find((p) => p === 'left' || p === 'right') ?? 'center';
  const vertical = parts.find((p) => p === 'top' || p === 'bottom') ?? 'center';
  return `${horizontal} ${vertical}`;
}

export function chromeThemeAssetUrl(extension: IExtension, relative: string): string {
  const encoded = relative.split('/').map(encodeURIComponent).join('/');
  const version = encodeURIComponent(extension.manifest.version);
  return `${INTERNAL_PROTOCOL}://${CHROME_THEME_HOST}/${extension.id}/${encoded}?v=${version}`;
}

const IMAGE_SIGNATURES: [string, number[]][] = [
  ['image/png', [0x89, 0x50, 0x4e, 0x47]],
  ['image/jpeg', [0xff, 0xd8, 0xff]],
  ['image/gif', [0x47, 0x49, 0x46, 0x38]],
  ['image/bmp', [0x42, 0x4d]],
];

export function sniffImageType(data: Uint8Array): string | null {
  for (const [type, signature] of IMAGE_SIGNATURES) {
    if (signature.every((byte, i) => data[i] === byte)) return type;
  }
  const ascii = (start: number, end: number) => String.fromCharCode(...data.subarray(start, end));
  if (data.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function imagePath(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const scale = (key: string) => {
    const n = parseFloat(key);
    return Number.isFinite(n) ? n : -1;
  };
  return Object.entries(value)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .sort(([a], [b]) => scale(b) - scale(a))[0]?.[1];
}

export function parseChromeTheme(extension: IExtension): IChromeTheme | null {
  const theme = manifestTheme(extension.manifest);
  if (!theme) return null;

  const result: IChromeTheme = {
    extensionId: extension.id,
    name: extension.manifest.name,
    frameColor: rgbToCss(theme.colors?.frame),
    shadeColor: darkColorToCss(theme.colors?.tab_background_text),
  };

  for (const key of BACKGROUND_IMAGES) {
    const value = imagePath(theme.images?.[key]);
    if (!value) continue;
    const relative = safeRelativePath(value);
    if (!relative) continue;

    result.backgroundImage = chromeThemeAssetUrl(extension, relative);
    result.backgroundPosition =
      key === 'theme_ntp_background'
        ? cssPosition(theme.properties?.ntp_background_alignment)
        : 'center top';
    break;
  }

  return result;
}
