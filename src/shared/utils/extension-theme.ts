import type { IExtension, IExtensionManifest } from '~/types';

export interface IManifestTheme {
  images?: Record<string, unknown>;
  colors?: Record<string, unknown>;
  properties?: Record<string, unknown>;
}

export function manifestTheme(manifest: IExtensionManifest): IManifestTheme | null {
  const theme = (manifest as Record<string, unknown>).theme;
  if (!theme || typeof theme !== 'object' || Array.isArray(theme)) return null;
  return theme as IManifestTheme;
}

export function isThemeExtension(extension: Pick<IExtension, 'manifest'>): boolean {
  return manifestTheme(extension.manifest) !== null;
}
