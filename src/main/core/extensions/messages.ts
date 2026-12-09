import fs from 'fs';
import path from 'path';
import type { IExtension } from '~/types';

const MESSAGE_PATTERN = /__MSG_([A-Za-z0-9_@]+?)__/g;
const PLACEHOLDER_PATTERN = /\$([A-Za-z0-9_@]+)\$/g;
const LOCALE_NAME = /^[A-Za-z]{2,3}([_-][A-Za-z0-9]{2,8})*$/;
const FALLBACK_LOCALE = 'en';

type TMessages = Map<string, string>;

function expandPlaceholders(message: string, placeholders: unknown): string {
  if (!placeholders || typeof placeholders !== 'object') return message;
  const contents = new Map<string, string>();
  for (const [name, placeholder] of Object.entries(placeholders)) {
    const content = (placeholder as { content?: unknown } | null)?.content;
    if (typeof content === 'string') contents.set(name.toLowerCase(), content);
  }
  return message.replace(
    PLACEHOLDER_PATTERN,
    (raw, name: string) => contents.get(name.toLowerCase()) ?? raw,
  );
}

function readMessages(extensionDir: string, locale: string): TMessages | null {
  if (!LOCALE_NAME.test(locale)) return null;
  const file = path.join(extensionDir, '_locales', locale, 'messages.json');
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;

  const messages: TMessages = new Map();
  for (const [key, entry] of Object.entries(parsed as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object') continue;
    const { message, placeholders } = entry as { message?: unknown; placeholders?: unknown };
    if (typeof message === 'string') {
      messages.set(key.toLowerCase(), expandPlaceholders(message, placeholders));
    }
  }
  return messages;
}

function localeChain(locale: string, defaultLocale: unknown): string[] {
  const chain = [locale];
  if (typeof defaultLocale === 'string') chain.push(defaultLocale);
  chain.push(FALLBACK_LOCALE);
  return [...new Set(chain)];
}

function needsLocalization(value: unknown): value is string {
  return typeof value === 'string' && value.includes('__MSG_');
}

export function localizeExtension(extension: IExtension, locale: string): IExtension {
  const { manifest } = extension;
  const action = manifest.action;
  const localizable =
    needsLocalization(manifest.name) ||
    needsLocalization(manifest.description) ||
    needsLocalization(manifest.short_name) ||
    needsLocalization(action?.default_title);
  if (!localizable) return extension;

  const loaded = localeChain(locale, manifest.default_locale)
    .map((name) => readMessages(extension.manifestPath, name))
    .filter((messages): messages is TMessages => messages !== null);

  const resolve = <T>(value: T): T => {
    if (!needsLocalization(value)) return value;
    return value.replace(MESSAGE_PATTERN, (raw, key: string) => {
      const lookup = key.toLowerCase();
      for (const messages of loaded) {
        const message = messages.get(lookup);
        if (message !== undefined) return message;
      }
      return raw;
    }) as T;
  };

  return {
    ...extension,
    manifest: {
      ...manifest,
      name: resolve(manifest.name),
      ...(manifest.description !== undefined && { description: resolve(manifest.description) }),
      ...(manifest.short_name !== undefined && { short_name: resolve(manifest.short_name) }),
      ...(action?.default_title !== undefined && {
        action: { ...action, default_title: resolve(action.default_title) },
      }),
    },
  };
}

export function localizeExtensions(extensions: IExtension[], locale: string): IExtension[] {
  return extensions.map((extension) => localizeExtension(extension, locale));
}
