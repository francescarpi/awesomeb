import { expect, test, beforeEach, afterEach, vi, describe } from 'vitest';
import { Menu } from 'electron';
import { Browser, partitions, Window } from '@/core';
import { initI18n, t } from '~/i18n';
import { desktopMenu } from './desktop';

interface ITemplateItem {
  label?: string;
  enabled?: boolean;
  click?: () => void;
}

let template: ITemplateItem[] = [];

describe('desktopMenu protection entries', () => {
  let browser: Browser;
  let window: Window;

  beforeEach(async () => {
    vi.spyOn(Menu, 'buildFromTemplate').mockImplementation((items) => {
      template = items as ITemplateItem[];
      return { popup: () => undefined, template: items } as never;
    });

    await initI18n();
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function item(label: string): ITemplateItem | undefined {
    return template.find((i) => i.label === label);
  }

  test('offers to protect an unprotected desktop', () => {
    const open = vi.spyOn(window.modal, 'open').mockImplementation(() => undefined as never);
    desktopMenu(browser, window, window.getDesktop(2)!);

    item(t('menu:contextDesktop.protect'))!.click!();

    expect(item(t('menu:contextDesktop.unprotect'))).toBeUndefined();
    expect(open).toHaveBeenCalledWith('desktop-password', {
      query: { desktopId: '2', mode: 'protect' },
    });
  });

  test('offers to remove the password of a protected desktop', () => {
    window.getDesktop(2)!.setPassword('pw');
    const open = vi.spyOn(window.modal, 'open').mockImplementation(() => undefined as never);
    desktopMenu(browser, window, window.getDesktop(2)!);

    item(t('menu:contextDesktop.unprotect'))!.click!();

    expect(open).toHaveBeenCalledWith('desktop-password', {
      query: { desktopId: '2', mode: 'unprotect' },
    });
  });

  test('disables saving tabs to bookmarks for a locked desktop', async () => {
    window.selectDesktop(2);
    await browser.openURL('http://secret.example.com');
    window.getDesktop(2)!.setPassword('pw');
    window.selectDesktop(1);

    desktopMenu(browser, window, window.getDesktop(2)!);

    expect(item(t('menu:contextDesktop.addTabsToBookmarks'))!.enabled).toBe(false);
  });

  test('disables actions that need an unlock on a locked desktop', () => {
    window.getDesktop(2)!.setPassword('pw');
    window.selectDesktop(2);

    desktopMenu(browser, window, window.getDesktop(2)!);

    expect(item(t('menu:contextDesktop.rename'))!.enabled).toBe(false);
    expect(item(t('menu:contextDesktop.changeTheme'))!.enabled).toBe(false);
    expect(item(t('menu:contextDesktop.unprotect'))!.enabled).toBe(false);
  });

  test('keeps those actions enabled on an unlocked desktop', () => {
    desktopMenu(browser, window, window.getDesktop(1)!);

    expect(item(t('menu:contextDesktop.rename'))!.enabled).toBe(true);
    expect(item(t('menu:contextDesktop.changeTheme'))!.enabled).toBe(true);
    expect(item(t('menu:contextDesktop.protect'))!.enabled).toBe(true);
  });
});
