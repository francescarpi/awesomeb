import { expect, test, describe, beforeEach, afterEach, vi } from 'vitest';
import { Extensions } from './extensions';
import {
  Browser,
  partitions,
  getThemes,
  getTheme,
  defaultTheme,
  windowOpenHadler,
  type Window,
} from '@/core';
import type { IWinDesConTab } from '~/types';
import { ExtensionPopup } from './popup';
import { webContents } from 'electron';
import { userDataPath, extensionsPath } from '@/paths';
import path from 'path';
import fs from 'fs';

function getExtensionsFilePath() {
  return path.join(userDataPath(), 'extensions.json');
}

function cleanExtensionsFile() {
  const filePath = getExtensionsFilePath();
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

function cleanExtensionsDirectory() {
  const extPath = extensionsPath();
  if (fs.existsSync(extPath)) {
    fs.rmSync(extPath, { recursive: true, force: true });
  }
}

function createValidExtensionJson(id: string, enabled = false) {
  return {
    id,
    manifest: {
      action: {
        default_icon: 'icon.png',
        default_popup: 'popup.html',
      },
      description: 'Test Extension',
      homepage_url: 'https://example.com',
      host_permissions: ['*://*/*'],
      icons: { '16': 'icon16.png' },
      key: 'test-key',
      manifest_version: 3,
      name: 'Test Extension',
      permissions: ['tabs'],
      udpate_url: 'https://example.com/update',
      version: '1.0.0',
    },
    manifestPath: '/path/to/manifest',
    icon: null,
    enabled,
  };
}

describe('Extensions', () => {
  let browser: Browser;

  beforeEach(() => {
    cleanExtensionsFile();
    cleanExtensionsDirectory();
    browser = new Browser();
  });

  afterEach(() => {
    cleanExtensionsFile();
    cleanExtensionsDirectory();
  });

  test('constructor succeeds with valid defaults', () => {
    const extensions = new Extensions(browser);
    expect(extensions).toBeDefined();
    expect(extensions.all).toEqual([]);
  });

  test('constructor with corrupted disk falls back to defaults', () => {
    const filePath = getExtensionsFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        extensions: 'not-an-object',
      }),
    );

    const extensions = new Extensions(browser);
    expect(extensions).toBeDefined();
    expect(extensions.all).toEqual([]);
  });

  test('all getter validates on read', () => {
    const extensions = new Extensions(browser);
    expect(extensions.all).toEqual([]);
  });

  test('active getter validates on read', () => {
    const extensions = new Extensions(browser);
    expect(extensions.active).toEqual([]);
  });

  test('toggle() changes enabled state', () => {
    const filePath = getExtensionsFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        extensions: {
          'test-ext': createValidExtensionJson('test-ext', false),
        },
      }),
    );

    const extensions = new Extensions(browser);
    // Mock async side effect to avoid unhandled rejections in test environment
    extensions.loadUnloadExtensionToAllSessions = async () => {};

    expect(extensions.getExtension('test-ext')?.enabled).toBe(false);

    const result = extensions.toggle('test-ext');
    expect(result).not.toBeNull();
    expect(result?.enabled).toBe(true);
    expect(extensions.getExtension('test-ext')?.enabled).toBe(true);

    extensions.toggle('test-ext');
    expect(extensions.getExtension('test-ext')?.enabled).toBe(false);
  });

  test('toggle() returns null for missing extension', () => {
    const extensions = new Extensions(browser);
    expect(extensions.toggle('non-existent')).toBeNull();
  });

  test('refresh() processes extensions from disk', () => {
    const extPath = extensionsPath();
    const manifestDir = path.join(extPath, 'test-ext', '1.0.0');
    fs.mkdirSync(manifestDir, { recursive: true });
    fs.writeFileSync(
      path.join(manifestDir, 'manifest.json'),
      JSON.stringify({
        action: {
          default_icon: 'icon.png',
          default_popup: 'popup.html',
        },
        description: 'Test Extension',
        homepage_url: 'https://example.com',
        host_permissions: ['*://*/*'],
        icons: { '16': 'icon16.png' },
        key: 'test-key',
        manifest_version: 3,
        name: 'Test Extension',
        permissions: ['tabs'],
        udpate_url: 'https://example.com/update',
        version: '1.0.0',
      }),
    );

    const extensions = new Extensions(browser);
    expect(extensions.all).toHaveLength(0);

    extensions.refresh();
    expect(extensions.all).toHaveLength(1);
    expect(extensions.all[0].id).toBe('test-ext');
  });

  test('refresh() accepts a manifest without description', () => {
    const manifestDir = path.join(extensionsPath(), 'no-desc', '1.0.0');
    fs.mkdirSync(manifestDir, { recursive: true });
    fs.writeFileSync(
      path.join(manifestDir, 'manifest.json'),
      JSON.stringify({ manifest_version: 3, name: 'No Desc', version: '1.0.0' }),
    );

    const extensions = new Extensions(browser);
    expect(() => extensions.refresh()).not.toThrow();
    expect(extensions.all.map((ext) => ext.id)).toEqual(['no-desc']);
    expect(extensions.getExtension('no-desc')?.source).toBe('unpacked');
  });

  test('refresh() skips an invalid manifest and keeps the others', () => {
    const validDir = path.join(extensionsPath(), 'good-ext', '1.0.0');
    const invalidDir = path.join(extensionsPath(), 'bad-ext', '1.0.0');
    const brokenDir = path.join(extensionsPath(), 'broken-ext', '1.0.0');
    fs.mkdirSync(validDir, { recursive: true });
    fs.mkdirSync(invalidDir, { recursive: true });
    fs.mkdirSync(brokenDir, { recursive: true });
    fs.writeFileSync(
      path.join(validDir, 'manifest.json'),
      JSON.stringify(createValidExtensionJson('good-ext').manifest),
    );
    fs.writeFileSync(
      path.join(invalidDir, 'manifest.json'),
      JSON.stringify({ manifest_version: 'three', version: '1.0.0' }),
    );
    fs.writeFileSync(path.join(brokenDir, 'manifest.json'), '{not json');

    const extensions = new Extensions(browser);
    expect(() => extensions.refresh()).not.toThrow();
    expect(extensions.all.map((ext) => ext.id)).toEqual(['good-ext']);
  });

  test('legacy stored entries without source load as unpacked and are migrated', () => {
    const filePath = getExtensionsFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const legacy = createValidExtensionJson('legacy-ext', true);
    fs.writeFileSync(filePath, JSON.stringify({ extensions: { 'legacy-ext': legacy } }));

    const extensions = new Extensions(browser);

    expect(extensions.getExtension('legacy-ext')).toEqual({ ...legacy, source: 'unpacked' });
    const persisted = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    expect(persisted.extensions['legacy-ext']).toEqual({ ...legacy, source: 'unpacked' });
  });

  test('refresh() preserves the webstore source of a stored entry', () => {
    const manifestDir = path.join(extensionsPath(), 'store-ext', '1.0.0');
    fs.mkdirSync(manifestDir, { recursive: true });
    const stored = {
      ...createValidExtensionJson('store-ext', true),
      manifestPath: manifestDir,
      source: 'webstore',
    };
    fs.writeFileSync(path.join(manifestDir, 'manifest.json'), JSON.stringify(stored.manifest));
    const filePath = getExtensionsFilePath();
    fs.writeFileSync(filePath, JSON.stringify({ extensions: { 'store-ext': stored } }));

    const extensions = new Extensions(browser);
    extensions.refresh();

    expect(extensions.getExtension('store-ext')).toMatchObject({
      enabled: true,
      manifestPath: manifestDir,
      source: 'webstore',
    });
  });

  test('refresh() marks a store entry unpacked when another folder replaces it', () => {
    const storeDir = path.join(extensionsPath(), 'store-ext', '1.0.0');
    const manualDir = path.join(extensionsPath(), 'store-ext', '2.0.0');
    const stored = {
      ...createValidExtensionJson('store-ext', true),
      manifestPath: storeDir,
      source: 'webstore',
    };
    for (const [dir, version] of [
      [storeDir, '1.0.0'],
      [manualDir, '2.0.0'],
    ]) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, 'manifest.json'),
        JSON.stringify({ ...stored.manifest, version }),
      );
    }
    fs.writeFileSync(
      getExtensionsFilePath(),
      JSON.stringify({ extensions: { 'store-ext': stored } }),
    );

    const extensions = new Extensions(browser);
    extensions.refresh();

    expect(extensions.getExtension('store-ext')).toMatchObject({
      enabled: true,
      manifestPath: manualDir,
      manifest: { version: '2.0.0' },
      source: 'unpacked',
    });
    const persisted = JSON.parse(fs.readFileSync(getExtensionsFilePath(), 'utf-8'));
    expect(persisted.extensions['store-ext'].source).toBe('unpacked');
  });

  test('getExtension() returns null for missing extension', () => {
    const extensions = new Extensions(browser);
    expect(extensions.getExtension('non-existent')).toBeNull();
  });

  describe('popup size', () => {
    type TSizeListener = (event: unknown, size: { width: number; height: number }) => void;
    let finishLoad: () => void;
    let resize: (width: number, height: number) => void;
    let bounds: () => Electron.Rectangle | undefined;

    function openPopup(x: number, windowHeight = 900): void {
      const listeners: TSizeListener[] = [];
      const loadListeners: (() => void)[] = [];
      vi.spyOn(webContents, 'on').mockImplementation(((name: string, listener: TSizeListener) => {
        if (name === 'preferred-size-changed') listeners.push(listener);
        if (name === 'did-finish-load') loadListeners.push(listener as never);
        return webContents;
      }) as never);
      const setBounds = vi.spyOn(ExtensionPopup.prototype, 'setBounds');
      const popup = new ExtensionPopup(browser, partitions.internal, x, 10);
      popup.registerPreferredSizeEvent({ bounds: { width: 1200, height: windowHeight } } as never);
      resize = (width, height) => listeners.forEach((fn) => fn(null, { width, height }));
      finishLoad = () => loadListeners.forEach((fn) => fn());
      bounds = () => setBounds.mock.lastCall?.[0];
    }

    beforeEach(() => {
      partitions.init();
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    test('loads visible and one pixel high, because hidden views load slowly', () => {
      const setVisible = vi.spyOn(ExtensionPopup.prototype, 'setVisible');
      openPopup(1000);

      expect(setVisible.mock.calls).toEqual([[true]]);
      expect(bounds()).toMatchObject({ width: 800, height: 1 });
    });

    test('follows every size change and keeps the right edge', () => {
      openPopup(1000);
      const right = bounds()!.x + bounds()!.width;

      for (const [width, height] of [
        [384, 485],
        [384, 546],
        [498, 546],
        [200, 100],
      ]) {
        resize(width, height);
        expect(bounds()).toEqual({ x: right - width, y: 40, width, height });
      }
    });

    test('limits the size like Chrome', () => {
      openPopup(1000);
      resize(1200, 1500);
      expect(bounds()).toMatchObject({ width: 800, height: 600 });
      resize(3, 3);
      expect(bounds()).toMatchObject({ width: 25, height: 25 });
    });

    test.each([
      ['uses a default size when the content has none', false, { width: 225, height: 100 }],
      ['keeps the measured size after loading', true, { width: 384, height: 485 }],
    ])('%s', (_name, measured, expected) => {
      vi.useFakeTimers();
      openPopup(1000);
      if (measured) resize(384, 485);
      finishLoad();
      vi.advanceTimersByTime(200);

      expect(bounds()).toMatchObject(expected);
      vi.useRealTimers();
    });

    test('ignores invalid sizes', () => {
      openPopup(1000);
      resize(0, 100);
      resize(Number.NaN, 100);
      expect(bounds()).toMatchObject({ width: 800, height: 1 });
    });
  });
});

describe('Extension popup and tab changes', () => {
  let browser: Browser;
  let window: Window;
  let firstTab: IWinDesConTab;

  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const isPopupOpen = () =>
    window.hasView('extension-popup') || window.hasView('extension-popup-overlay');

  beforeEach(async () => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
    vi.spyOn(browser, 'activeWindow', 'get').mockReturnValue(window);
    firstTab = (await browser.openURL('https://one.example.com', { selectTab: true }))!;
    await flush();

    vi.spyOn(browser.extensions, 'getExtension').mockReturnValue(
      createValidExtensionJson('ext', true) as never,
    );
    browser.extensions.openPopup('ext', window, partitions.internal, 1000, 10);
    expect(isPopupOpen()).toBe(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('closes when a link of the popup opens a foreground tab', async () => {
    windowOpenHadler(browser, {
      url: 'https://two.example.com',
      disposition: 'foreground-tab',
      features: '',
    } as never);
    expect(isPopupOpen()).toBe(true);
    await flush();
    expect(isPopupOpen()).toBe(false);
  });

  test('stays open when the tab opens in the background', async () => {
    windowOpenHadler(browser, {
      url: 'https://two.example.com',
      disposition: 'background-tab',
      features: '',
    } as never);
    await flush();
    expect(isPopupOpen()).toBe(true);
  });

  test('closes when another tab is selected', async () => {
    const second = (await browser.openURL('https://two.example.com'))!;
    await flush();
    expect(isPopupOpen()).toBe(true);
    await window.selectTab(second.tab.id);
    await flush();
    expect(isPopupOpen()).toBe(false);
    expect(firstTab.tab.isClosed).toBe(false);
  });

  test('closes when another desktop is selected', async () => {
    window.selectDesktop('next');
    await flush();
    expect(isPopupOpen()).toBe(false);
  });
});

describe('Extensions with Chrome themes', () => {
  let browser: Browser;

  function themeJson(id: string, enabled: boolean) {
    return {
      id,
      manifest: {
        manifest_version: 2,
        name: `Theme ${id}`,
        version: '1',
        theme: {
          images: { theme_ntp_background: 'images/bg.png' },
          colors: { frame: [66, 116, 201] },
        },
      },
      manifestPath: `/path/to/${id}`,
      icon: null,
      enabled,
    };
  }

  function writeStore(extensions: Record<string, unknown>) {
    const filePath = getExtensionsFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify({ extensions }));
  }

  beforeEach(() => {
    cleanExtensionsFile();
    cleanExtensionsDirectory();
    browser = new Browser();
  });

  afterEach(() => {
    cleanExtensionsFile();
    cleanExtensionsDirectory();
  });

  test('active excludes themes and themes lists the enabled ones', () => {
    writeStore({
      ext: createValidExtensionJson('ext', true),
      themeA: themeJson('themeA', true),
      themeB: themeJson('themeB', true),
      themeC: themeJson('themeC', false),
    });

    const extensions = new Extensions(browser);
    expect(extensions.active.map((e) => e.id)).toEqual(['ext']);
    expect(extensions.themes.map((t) => t.extensionId)).toEqual(['themeA', 'themeB']);
    expect(extensions.themes[0].frameColor).toBe('rgb(66, 116, 201)');
  });

  test('enabling a theme keeps the other themes enabled', () => {
    writeStore({
      themeA: themeJson('themeA', true),
      themeB: themeJson('themeB', false),
    });

    const extensions = new Extensions(browser);
    extensions.loadUnloadExtensionToAllSessions = async () => {};

    extensions.toggle('themeB');
    expect(extensions.getExtension('themeA')?.enabled).toBe(true);
    expect(extensions.getExtension('themeB')?.enabled).toBe(true);
  });

  test('themes use the localized extension name', () => {
    const dir = path.join(userDataPath(), 'localized-theme');
    fs.mkdirSync(path.join(dir, '_locales', 'en'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '_locales', 'en', 'messages.json'),
      JSON.stringify({ themeName: { message: 'Spring Flowers' } }),
    );
    const theme = themeJson('themeA', true);
    writeStore({
      themeA: {
        ...theme,
        manifestPath: dir,
        manifest: { ...theme.manifest, name: '__MSG_themeName__', default_locale: 'en' },
      },
    });

    try {
      const extensions = new Extensions(browser);
      expect(extensions.themes[0].name).toBe('Spring Flowers');
      expect(extensions.getExtension('themeA')?.manifest.name).toBe('__MSG_themeName__');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('enabled themes are offered as desktop themes', () => {
    writeStore({
      themeA: themeJson('themeA', true),
      themeB: themeJson('themeB', false),
    });

    new Extensions(browser);
    const themes = getThemes();
    const theme = themes.get('chrome:themeA');

    expect(theme?.chrome?.name).toBe('Theme themeA');
    expect(theme?.primary).toBe('rgb(66, 116, 201)');
    expect(themes.has('chrome:themeB')).toBe(false);
    expect(themes.has('blue')).toBe(true);
    expect(getTheme('chrome:themeB').name).toBe(defaultTheme.name);
  });

  test('themes are never loaded into sessions', async () => {
    writeStore({ themeA: themeJson('themeA', true) });
    const extensions = new Extensions(browser);
    const spy = vi.spyOn(partitions, 'allForExtensions', 'get');

    await extensions.loadUnloadExtensionToAllSessions('themeA', 'load');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
