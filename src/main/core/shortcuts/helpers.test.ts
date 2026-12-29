import { describe, expect, test, beforeEach, afterEach } from 'vitest';
import i18next from 'i18next';
import { getActiveMap, getShortcut } from './helpers';
import { config } from '@/core';
import { getShortcutMaps } from './index';
import { initI18n } from '~/i18n';

describe('getActiveMap', () => {
  let originalOverrides: Record<string, string> | undefined;

  beforeEach(() => {
    originalOverrides = { ...(config.config.shortcutsOverrides ?? {}) };
    config.save({ ...config.config, shortcutsOverrides: {} });
  });

  afterEach(() => {
    config.save({ ...config.config, shortcutsOverrides: originalOverrides ?? {} });
  });

  test('returns the default map when there are no overrides', () => {
    const map = getActiveMap();
    expect(map.id).toBe('generic-ansi');
    expect(map.shortcuts.performCommand.key).toBe('CmdOrCtrl+P');
    expect(map.shortcuts.newTab.key).toBe('CmdOrCtrl+T');
  });

  test('applies overrides on top of the default map', () => {
    config.save({
      ...config.config,
      shortcutsOverrides: {
        performCommand: 'CmdOrCtrl+K',
      },
    });

    const map = getActiveMap();
    expect(map.shortcuts.performCommand.key).toBe('CmdOrCtrl+K');
    expect(map.shortcuts.newTab.key).toBe('CmdOrCtrl+T');
  });

  test('returns a clone that does not leak back to getShortcutMaps()', () => {
    const map = getActiveMap();
    map.shortcuts.performCommand.key = 'CmdOrCtrl+Z';

    expect(getShortcutMaps()['generic-ansi'].shortcuts.performCommand.key).toBe('CmdOrCtrl+P');
    expect(getShortcut('performCommand').key).toBe('CmdOrCtrl+P');
  });

  test('ignores override ids that do not exist in the map', () => {
    config.save({
      ...config.config,
      shortcutsOverrides: {
        nonExistentShortcut: 'CmdOrCtrl+Q',
        performCommand: 'CmdOrCtrl+K',
      },
    });

    const map = getActiveMap();
    expect(map.shortcuts.performCommand.key).toBe('CmdOrCtrl+K');
    expect(map.shortcuts.nonExistentShortcut).toBeUndefined();
  });
});

describe('getShortcut', () => {
  let originalOverrides: Record<string, string> | undefined;

  beforeEach(() => {
    originalOverrides = { ...(config.config.shortcutsOverrides ?? {}) };
    config.save({ ...config.config, shortcutsOverrides: {} });
  });

  afterEach(() => {
    config.save({ ...config.config, shortcutsOverrides: originalOverrides ?? {} });
  });

  test('returns the default key when there are no overrides', () => {
    expect(getShortcut('newTab').key).toBe('CmdOrCtrl+T');
  });

  test('returns the saved override key (issue #599)', () => {
    config.save({
      ...config.config,
      shortcutsOverrides: { newTab: 'CmdOrCtrl+Shift+Y' },
    });

    expect(getShortcut('newTab').key).toBe('CmdOrCtrl+Shift+Y');
    expect(getShortcut('newWindow').key).toBe(
      getShortcutMaps()['generic-ansi'].shortcuts.newWindow.key,
    );
  });

  test('follows changes of the language, the map and the overrides', async () => {
    await initI18n();
    const { shortcutMap } = config.config;
    try {
      expect(getShortcut('newTab').label).toBe(i18next.t('menu:file.newTab', { lng: 'en' }));

      await i18next.changeLanguage('es');
      expect(getShortcut('newTab').label).toBe(i18next.t('menu:file.newTab', { lng: 'es' }));
      expect(getShortcut('newTab').label).not.toBe(i18next.t('menu:file.newTab', { lng: 'en' }));

      config.save({ ...config.config, shortcutsOverrides: { newTab: 'CmdOrCtrl+Alt+N' } });
      expect(getShortcut('newTab').key).toBe('CmdOrCtrl+Alt+N');

      config.save({ ...config.config, shortcutsOverrides: {}, shortcutMap: 'generic-iso' });
      expect(getShortcut('newTab')).toEqual(getShortcutMaps()['generic-iso'].shortcuts.newTab);
    } finally {
      await i18next.changeLanguage('en');
      config.save({ ...config.config, shortcutMap });
    }
  });

  test('throws for an unknown shortcut id', () => {
    expect(() => getShortcut('nonExistentShortcut')).toThrow(
      'Shortcut with id "nonExistentShortcut" not found in map "generic-ansi".',
    );
  });
});

describe('openFile shortcut (issue #596)', () => {
  test('is not exposed as an editable shortcut in any map', () => {
    for (const map of Object.values(getShortcutMaps())) {
      expect(map.shortcuts.openFile, `map "${map.id}"`).toBeUndefined();
    }
  });
});
