import { beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { Browser, partitions, Window } from '@/core';
import { initI18n } from '~/i18n';
import * as desktopProtect from './desktop-protect';
import * as desktopUnprotect from './desktop-unprotect';

beforeAll(async () => {
  await initI18n();
});

describe('Desktop protection commands', () => {
  let browser: Browser;
  let window: Window;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
  });

  function visibility(command: typeof desktopProtect.Command) {
    return command.visible!({
      browser,
      window,
      desktop: window.selectedDesktop,
      tabContainer: null,
      tab: null,
    });
  }

  test('protect-desktop opens the password modal in protect mode', () => {
    expect(desktopProtect.Command.modal).toEqual({
      page: 'desktop-password',
      props: { query: { mode: 'protect' } },
    });
  });

  test('unprotect-desktop opens the password modal in unprotect mode', () => {
    expect(desktopUnprotect.Command.modal).toEqual({
      page: 'desktop-password',
      props: { query: { mode: 'unprotect' } },
    });
  });

  test('protect-desktop is offered only on unprotected desktops', () => {
    expect(visibility(desktopProtect.Command)).toBe(true);
    window.setDesktopPassword(1, 'pw');
    expect(visibility(desktopProtect.Command)).toBe(false);
  });

  test('unprotect-desktop is offered only on an unlocked protected desktop', () => {
    expect(visibility(desktopUnprotect.Command)).toBe(false);

    window.setDesktopPassword(1, 'pw');
    expect(visibility(desktopUnprotect.Command)).toBe(true);

    window.selectDesktop(2);
    window.selectDesktop(1);
    expect(visibility(desktopUnprotect.Command)).toBe(false);
  });

  test('protect-desktop handler sets the password', async () => {
    await browser.performCommand(window, 'protect-desktop', { desktopId: 2, password: 'pw' });
    expect(window.getDesktop(2)!.checkPassword('pw')).toBe(true);
  });

  test('unprotect-desktop handler needs the current password', async () => {
    window.setDesktopPassword(2, 'pw');

    await browser.performCommand(window, 'unprotect-desktop', { desktopId: 2, password: 'no' });
    expect(window.getDesktop(2)!.isProtected).toBe(true);

    await browser.performCommand(window, 'unprotect-desktop', { desktopId: 2, password: 'pw' });
    expect(window.getDesktop(2)!.isProtected).toBe(false);
  });
});
