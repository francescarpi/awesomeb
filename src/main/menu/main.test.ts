import { Menu } from 'electron';
import i18next from 'i18next';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { Browser, partitions, visitHistory } from '@/core';
import { mainMenu } from './main';
import { initI18n } from '~/i18n';

type TemplateItem = {
  label?: string;
  submenu?: TemplateItem[];
  accelerator?: string | undefined;
  enabled?: boolean;
  role?: string;
};

function findLabel(items: TemplateItem[] | undefined, label: string): TemplateItem | undefined {
  return items?.find((item) => item.label === label);
}

function hasMatchingLabel(items: TemplateItem[] | undefined, pattern: RegExp): boolean {
  return items?.some((item) => item.label !== undefined && pattern.test(item.label)) ?? false;
}

function findAppMenu(template: TemplateItem[]): TemplateItem | undefined {
  return template.find((item) => item.role === 'appMenu');
}

let browser: Browser;

beforeAll(initI18n);
afterAll(() => i18next.changeLanguage('en'));

beforeEach(() => {
  browser = new Browser();
  partitions.init();
  browser.createWindow(1, { withDesktops: true });
});

async function buildTemplate(): Promise<TemplateItem[]> {
  const captured: unknown[] = [];
  vi.spyOn(Menu, 'buildFromTemplate').mockImplementation((template) => {
    captured.push(template);
    return template as unknown as Menu;
  });
  await mainMenu(browser, false);
  return captured[captured.length - 1] as TemplateItem[];
}

describe('mainMenu translations', () => {
  test('renders the File menu in Spanish', async () => {
    await i18next.changeLanguage('es');
    const template = await buildTemplate();

    const file = findLabel(template, 'Archivo');
    expect(file, 'File menu should be translated').toBeDefined();

    const expected = [
      'Ejecutar comando',
      'Nueva ventana',
      'Nueva pestaña',
      'Pegar e ir',
      'Abrir archivo...',
      'Abrir pestaña cerrada recientemente',
    ];
    for (const label of expected) {
      expect(findLabel(file!.submenu, label), `missing File item "${label}"`).toBeDefined();
    }
  });

  test('interpolates desktop and tab entries in Spanish', async () => {
    await i18next.changeLanguage('es');
    const template = await buildTemplate();

    const desktops = findLabel(template, 'Escritorios');
    expect(desktops).toBeDefined();
    expect(findLabel(desktops!.submenu, 'Buscar escritorio')).toBeDefined();
    expect(findLabel(desktops!.submenu, 'Anterior')).toBeDefined();
    expect(findLabel(desktops!.submenu, 'Siguiente')).toBeDefined();
    expect(hasMatchingLabel(desktops!.submenu, /^Escritorio \d+$/)).toBe(true);

    const tabs = findLabel(template, 'Pestañas');
    expect(tabs).toBeDefined();
    expect(findLabel(tabs!.submenu, 'Buscar pestaña')).toBeDefined();
    expect(hasMatchingLabel(tabs!.submenu, /^Pestaña \d+$/)).toBe(true);
  });

  test('renders zoom actions in Spanish', async () => {
    await i18next.changeLanguage('es');
    const template = await buildTemplate();

    const tabs = findLabel(template, 'Pestañas');
    expect(findLabel(tabs!.submenu, 'Acercar')).toBeDefined();
    expect(findLabel(tabs!.submenu, 'Alejar')).toBeDefined();
    expect(findLabel(tabs!.submenu, 'Restablecer zoom')).toBeDefined();
  });

  test('renders the Bookmarks menu in Catalan', async () => {
    await i18next.changeLanguage('ca');
    const template = await buildTemplate();

    const bookmarks = findLabel(template, "Adreces d'interès");
    expect(bookmarks).toBeDefined();
    expect(findLabel(bookmarks!.submenu, "Gestiona les adreces d'interès")).toBeDefined();
    expect(findLabel(bookmarks!.submenu, "Obre una adreça d'interès")).toBeDefined();
  });

  test('keeps menu structure identical across locales', async () => {
    const topLevelCounts: number[] = [];
    const fileAccelerators: Array<Array<string | undefined>> = [];

    for (const lng of ['en', 'es', 'ca']) {
      await i18next.changeLanguage(lng);
      const template = await buildTemplate();
      topLevelCounts.push(template.length);

      const file = template.find((item) =>
        ['File', 'Archivo', 'Fitxer'].includes(item.label ?? ''),
      );
      fileAccelerators.push((file?.submenu ?? []).map((item) => item.accelerator));
    }

    expect(new Set(topLevelCounts).size).toBe(1);
    expect(fileAccelerators[0]).toEqual(fileAccelerators[1]);
    expect(fileAccelerators[0]).toEqual(fileAccelerators[2]);
  });
});

describe('appMenu check for updates', () => {
  const originalPlatform = process.platform;

  beforeEach(() => {
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
  });

  test('renders the check for updates item in every locale', async () => {
    const expected: Record<string, string> = {
      en: 'Check for Updates',
      es: 'Buscar actualizaciones',
      ca: 'Comprova si hi ha actualitzacions',
    };

    for (const [lng, label] of Object.entries(expected)) {
      await i18next.changeLanguage(lng);
      const template = await buildTemplate();

      const appMenu = findAppMenu(template);
      expect(appMenu, `app menu should exist for "${lng}"`).toBeDefined();
      expect(
        findLabel(appMenu!.submenu, label),
        `missing app menu item "${label}" for "${lng}"`,
      ).toBeDefined();
    }
  });

  test('disables the item while an update check is in progress', async () => {
    await i18next.changeLanguage('en');

    const template = await buildTemplate();
    const appMenu = findAppMenu(template);
    const item = findLabel(appMenu!.submenu, 'Check for Updates');
    expect(item, 'check for updates item should exist').toBeDefined();
    expect(item!.enabled, 'item should be enabled when no check is running').toBe(true);

    vi.spyOn(browser.appUpdater, 'isChecking', 'get').mockReturnValue(true);

    const checkingTemplate = await buildTemplate();
    const checkingAppMenu = findAppMenu(checkingTemplate);
    const checkingItem = findLabel(checkingAppMenu!.submenu, 'Check for Updates');
    expect(checkingItem, 'check for updates item should exist').toBeDefined();
    expect(checkingItem!.enabled, 'item should be disabled while checking').toBe(false);
  });
});

describe('History menu', () => {
  type ClickableItem = TemplateItem & { type?: string; click: () => Promise<void> };

  const historyMenu = async (label = 'History') =>
    findLabel(await buildTemplate(), label)!.submenu as ClickableItem[];
  const recentLabels = (items: ClickableItem[]) => {
    const separator = items.findIndex((item) => item.type === 'separator');
    return separator === -1 ? [] : items.slice(separator + 1).map((item) => item.label);
  };

  beforeEach(async () => {
    await i18next.changeLanguage('en');
    visitHistory.deleteAll();
  });

  afterEach(() => {
    vi.useRealTimers();
    visitHistory.deleteAll();
  });

  test('renders the fixed items in every locale', async () => {
    const expected: Record<string, [string, string, string]> = {
      en: ['History', 'Show full history', 'Recently closed tabs'],
      es: ['Historial', 'Mostrar historial completo', 'Pestañas cerradas recientemente'],
      ca: ['Historial', "Mostra l'historial complet", 'Pestanyes tancades recentment'],
    };

    for (const [lng, [menu, full, closed]] of Object.entries(expected)) {
      await i18next.changeLanguage(lng);
      const items = await historyMenu(menu);
      expect(items.map((item) => item.label)).toEqual([full, closed]);
      expect(items[0].accelerator).toBe(
        process.platform === 'darwin' ? 'CmdOrCtrl+Y' : 'CmdOrCtrl+H',
      );
    }
  });

  test.each([
    ['darwin', 'CmdOrCtrl+Y'],
    ['win32', 'CmdOrCtrl+H'],
    ['linux', 'CmdOrCtrl+H'],
  ])('uses a free shortcut on %s', async (platform, accelerator) => {
    const original = process.platform;
    Object.defineProperty(process, 'platform', { value: platform, configurable: true });
    try {
      const template = await buildTemplate();
      const accelerators = template.flatMap((menu) => menu.submenu ?? []).map((i) => i.accelerator);
      expect((await historyMenu())[0].accelerator).toBe(accelerator);
      expect(accelerators.filter((key) => key === accelerator)).toHaveLength(1);
    } finally {
      Object.defineProperty(process, 'platform', { value: original, configurable: true });
    }
  });

  test('opens the full history', async () => {
    const [full] = await historyMenu();
    const performSpy = vi.spyOn(browser, 'performCommand').mockResolvedValue(undefined);

    await full.click();

    expect(performSpy).toHaveBeenCalledWith(browser.activeWindow, 'manage-history');
  });

  test('lists the last ten pages, newest first, and opens them', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    for (let i = 1; i <= 12; i++) {
      vi.setSystemTime(1_800_000_000_000 + i * 1000);
      visitHistory.addUrl({ url: `https://site${i}.com/`, title: `Site ${i}` });
    }

    const items = await historyMenu();
    expect(recentLabels(items)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map((i) => `Site ${i}`));

    const openSpy = vi.spyOn(browser, 'openURL').mockResolvedValue(null);
    await (findLabel(items, 'Site 12') as ClickableItem).click();
    expect(openSpy).toHaveBeenCalledWith('https://site12.com/', { selectTab: true });
  });

  test('reflects visits added and deleted after the menu was built', async () => {
    visitHistory.addUrl({ url: 'https://a.com/', title: 'A' });
    expect(recentLabels(await historyMenu())).toEqual(['A']);

    visitHistory.deleteUrls(['https://a.com/']);
    expect(recentLabels(await historyMenu())).toEqual([]);
  });

  test('escapes ampersands and line breaks, and falls back to the url', async () => {
    visitHistory.addUrl({ url: 'https://a.com/', title: 'Tom &\n Jerry' });
    expect(recentLabels(await historyMenu())).toEqual(['Tom && Jerry']);

    visitHistory.deleteAll();
    visitHistory.addUrl({ url: 'https://b.com/', title: '' });
    expect(recentLabels(await historyMenu())).toEqual(['https://b.com/']);
  });

  test('hides the visited pages while the desktop is locked', async () => {
    visitHistory.addUrl({ url: 'https://a.com/', title: 'A' });
    vi.spyOn(browser.activeWindow!, 'isSelectedDesktopLocked', 'get').mockReturnValue(true);

    const items = await historyMenu();

    expect(recentLabels(items)).toEqual([]);
    expect(items[0].enabled).toBe(false);
  });

  test('lists the recently closed tabs and reopens the chosen one', async () => {
    expect((await historyMenu())[1].enabled).toBe(false);

    const opened = await browser.openURL('https://closed.com/', { selectTab: true });
    vi.spyOn(browser, 'accessibleClosedTabs', 'get').mockReturnValue([opened!]);

    const closed = (await historyMenu())[1];
    expect(closed.enabled).toBe(true);
    expect(closed.submenu).toHaveLength(1);

    const performSpy = vi.spyOn(browser, 'performCommand').mockResolvedValue(undefined);
    await (closed.submenu![0] as ClickableItem).click();
    expect(performSpy).toHaveBeenCalledWith(browser.activeWindow, 'open-closed', {
      id: opened!.tab.id,
    });
  });
});

describe('Tools menu', () => {
  test('renders the extensions item in every locale', async () => {
    const expected: Record<string, [string, string]> = {
      en: ['Tools', 'Extensions'],
      es: ['Herramientas', 'Extensiones'],
      ca: ['Eines', 'Extensions'],
    };

    for (const [lng, [menuLabel, itemLabel]] of Object.entries(expected)) {
      await i18next.changeLanguage(lng);
      const tools = findLabel(await buildTemplate(), menuLabel);
      expect(findLabel(tools?.submenu, itemLabel), `missing item for "${lng}"`).toBeDefined();
    }
  });

  test('performs the manage-extensions command when clicked', async () => {
    await i18next.changeLanguage('en');
    const template = await buildTemplate();
    const window = browser.activeWindow!;
    const performSpy = vi.spyOn(browser, 'performCommand').mockResolvedValue(undefined);

    const tools = findLabel(template, 'Tools');
    const extensions = findLabel(tools!.submenu, 'Extensions') as TemplateItem & {
      click: () => Promise<void>;
    };
    expect(extensions.enabled).toBe(true);

    await extensions.click();

    expect(performSpy).toHaveBeenCalledWith(window, 'manage-extensions');
  });
});

describe('Help menu', () => {
  test.each([
    ['en', 'Help', ['Documentation', "What's New"]],
    ['es', 'Ayuda', ['Documentación', 'Novedades']],
    ['ca', 'Ajuda', ['Documentació', 'Novetats']],
  ])('is the last menu and has two items in "%s"', async (lng, menuLabel, itemLabels) => {
    await i18next.changeLanguage(lng);
    const help = (await buildTemplate()).at(-1);

    expect(help?.role).toBe('help');
    expect(help?.label).toBe(menuLabel);
    expect(help?.submenu?.map((item) => item.label)).toEqual(itemLabels);
  });

  test.each([
    ['en', 'https://awesomeb.app/'],
    ['es', 'https://awesomeb.app/es/'],
    ['ca', 'https://awesomeb.app/ca/'],
  ])('opens the website in the app language "%s"', async (lng, home) => {
    await i18next.changeLanguage(lng);
    const window = browser.activeWindow!;
    const openSpy = vi.spyOn(browser, 'openURL').mockResolvedValue(null);
    const help = (await buildTemplate()).at(-1);

    for (const item of help!.submenu!) {
      await (item as TemplateItem & { click: () => Promise<void> }).click();
    }

    expect(openSpy.mock.calls).toEqual([
      [home, { selectTab: true, window }],
      [`${home}changelog/`, { selectTab: true, window }],
    ]);
  });

  test('links to a version without its suffix and ignores invalid ones', async () => {
    await i18next.changeLanguage('en');
    const window = browser.activeWindow!;
    const openSpy = vi.spyOn(browser, 'openURL').mockResolvedValue(null);

    await browser.performCommand(window, 'open-changelog', { version: '0.33.0-alpha' });
    await browser.performCommand(window, 'open-changelog', { version: 'nope' });

    expect(openSpy.mock.calls.map(([url]) => url)).toEqual([
      'https://awesomeb.app/changelog/#0.33.0',
      'https://awesomeb.app/changelog/',
    ]);
  });
});

describe('File menu Open File item (issue #596)', () => {
  test('performs the tab-open-file command when clicked', async () => {
    await i18next.changeLanguage('en');
    const template = await buildTemplate();
    const window = browser.activeWindow!;
    const performSpy = vi.spyOn(browser, 'performCommand').mockResolvedValue(undefined);

    const file = findLabel(template, 'File');
    const openFile = findLabel(file!.submenu, 'Open file...') as TemplateItem & {
      click: () => Promise<void>;
    };
    expect(openFile).toBeDefined();
    expect(openFile.enabled).toBe(true);

    await openFile.click();

    expect(performSpy).toHaveBeenCalledTimes(1);
    expect(performSpy).toHaveBeenCalledWith(window, 'tab-open-file');
  });
});
