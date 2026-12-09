import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { IExtension } from '~/types';
import { localizeExtension, localizeExtensions } from './messages';

describe('localizeExtension', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ab-ext-messages-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function writeMessages(locale: string, content: unknown) {
    const localeDir = path.join(dir, '_locales', locale);
    fs.mkdirSync(localeDir, { recursive: true });
    fs.writeFileSync(
      path.join(localeDir, 'messages.json'),
      typeof content === 'string' ? content : JSON.stringify(content),
    );
  }

  function extension(manifest: Record<string, unknown> = {}): IExtension {
    return {
      id: 'abcdefghijklmnopabcdefghijklmnop',
      manifest: {
        manifest_version: 3,
        name: '__MSG_appName__',
        description: '__MSG_appDesc__',
        version: '1.0.0',
        default_locale: 'en',
        action: { default_title: '__MSG_appTitle__', default_popup: 'popup.html' },
        ...manifest,
      },
      manifestPath: dir,
      icon: null,
      enabled: true,
      source: 'webstore',
    } as IExtension;
  }

  test('resolves name, description and action title with the current locale', () => {
    writeMessages('en', {
      appName: { message: 'Sample' },
      appDesc: { message: 'English description' },
      appTitle: { message: 'English title' },
    });
    writeMessages('es', {
      appName: { message: 'Ejemplo' },
      appDesc: { message: 'Descripción en español' },
      appTitle: { message: 'Título' },
    });

    const localized = localizeExtension(extension(), 'es');

    expect(localized.manifest.name).toBe('Ejemplo');
    expect(localized.manifest.description).toBe('Descripción en español');
    expect(localized.manifest.action?.default_title).toBe('Título');
    expect(localized.manifest.action?.default_popup).toBe('popup.html');
  });

  test('falls back to default_locale when the current locale lacks the message', () => {
    writeMessages('fr', { appName: { message: 'Exemple' }, appDesc: { message: 'Description' } });
    writeMessages('ca', { appDesc: { message: 'Descripció' } });

    const localized = localizeExtension(extension({ default_locale: 'fr' }), 'ca');

    expect(localized.manifest.name).toBe('Exemple');
    expect(localized.manifest.description).toBe('Descripció');
  });

  test('falls back to en when neither the current nor the default locale has it', () => {
    writeMessages('en', { appName: { message: 'Sample' } });

    const localized = localizeExtension(extension({ default_locale: 'de' }), 'ca');

    expect(localized.manifest.name).toBe('Sample');
  });

  test('matches message keys case-insensitively', () => {
    writeMessages('en', { APPNAME: { message: 'Sample' }, AppDesc: { message: 'Described' } });

    const localized = localizeExtension(extension(), 'en');

    expect(localized.manifest.name).toBe('Sample');
    expect(localized.manifest.description).toBe('Described');
  });

  test('replaces every placeholder embedded in a string', () => {
    writeMessages('en', { brand: { message: 'Acme' }, product: { message: 'Notes' } });

    const localized = localizeExtension(
      extension({ name: '__MSG_brand__ - __MSG_product__' }),
      'en',
    );

    expect(localized.manifest.name).toBe('Acme - Notes');
  });

  test('resolves adjacent tokens separately', () => {
    writeMessages('en', { brand: { message: 'Acme' }, product: { message: 'Notes' } });

    const localized = localizeExtension(extension({ name: '__MSG_brand____MSG_product__' }), 'en');

    expect(localized.manifest.name).toBe('AcmeNotes');
  });

  test('resolves message keys containing underscores', () => {
    writeMessages('en', { app_name: { message: 'Underscored' } });

    const localized = localizeExtension(extension({ name: '__MSG_app_name__' }), 'en');

    expect(localized.manifest.name).toBe('Underscored');
  });

  test('expands named placeholders case-insensitively', () => {
    writeMessages('en', {
      appName: { message: '$PRODUCT$ Pro', placeholders: { product: { content: 'Acme' } } },
      appDesc: { message: '$Unknown$ by $1', placeholders: { product: { content: 'Acme' } } },
    });

    const localized = localizeExtension(extension(), 'en');

    expect(localized.manifest.name).toBe('Acme Pro');
    expect(localized.manifest.description).toBe('$Unknown$ by $1');
  });

  test('keeps positional content of a named placeholder untouched', () => {
    writeMessages('en', {
      appName: { message: 'Hi $who$', placeholders: { WHO: { content: '$1' } } },
      appDesc: { message: '$a$', placeholders: { a: { content: 42 }, b: 'bad' } },
    });

    const localized = localizeExtension(extension(), 'en');

    expect(localized.manifest.name).toBe('Hi $1');
    expect(localized.manifest.description).toBe('$a$');
  });

  test('keeps the raw string when the messages file is missing', () => {
    const localized = localizeExtension(extension(), 'es');

    expect(localized.manifest.name).toBe('__MSG_appName__');
    expect(localized.manifest.description).toBe('__MSG_appDesc__');
    expect(localized.manifest.action?.default_title).toBe('__MSG_appTitle__');
  });

  test('keeps the raw string when the messages file is invalid JSON', () => {
    writeMessages('en', '{ not json');

    const localized = localizeExtension(extension(), 'en');

    expect(localized.manifest.name).toBe('__MSG_appName__');
  });

  test('keeps the raw string when the message entry has no string message', () => {
    writeMessages('en', { appName: { message: 42 }, appDesc: 'plain' });

    const localized = localizeExtension(extension(), 'en');

    expect(localized.manifest.name).toBe('__MSG_appName__');
    expect(localized.manifest.description).toBe('__MSG_appDesc__');
  });

  test('ignores locale names that try to leave the extension folder', () => {
    fs.mkdirSync(path.join(dir, 'escape'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'escape', 'messages.json'),
      JSON.stringify({ appName: { message: 'Escaped' } }),
    );

    const localized = localizeExtension(extension({ default_locale: '../escape' }), 'en');

    expect(localized.manifest.name).toBe('__MSG_appName__');
  });

  test('does not mutate the given extension', () => {
    writeMessages('en', { appName: { message: 'Sample' }, appTitle: { message: 'Title' } });
    const original = extension();
    const snapshot = structuredClone(original);

    const localized = localizeExtension(original, 'en');

    expect(localized.manifest.name).toBe('Sample');
    expect(original).toEqual(snapshot);
  });

  test('returns the same extension when nothing needs to be localized', () => {
    const plain = extension({ name: 'Plain', description: 'Plain text', action: undefined });

    expect(localizeExtension(plain, 'en')).toBe(plain);
  });

  test('localizes a list of extensions', () => {
    writeMessages('en', { appName: { message: 'Sample' } });

    const [localized] = localizeExtensions([extension()], 'en');

    expect(localized.manifest.name).toBe('Sample');
  });
});
