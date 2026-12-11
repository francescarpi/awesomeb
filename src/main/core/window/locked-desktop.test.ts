import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { IpcMainEvent, Session } from 'electron';
import { Browser, config, getCommands, partitions, permissions, Window } from '@/core';
import { registerSessionEvents } from '@/core/browser/events.session';
import { AlertPrompt, ConfirmPrompt, PromptPrompt } from '@/core/prompts/models';
import { registerTabEvents } from '@/core/tab/events';
import type { Tab } from '@/core/tab/tab';
import { initI18n } from '~/i18n';
import type { IWinDesConTab } from '~/types';

beforeAll(async () => {
  await initI18n();
});

describe('Locked desktop guards', () => {
  let browser: Browser;
  let window: Window;
  let protectedTab: IWinDesConTab;

  beforeEach(async () => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
    vi.spyOn(browser, 'activeWindow', 'get').mockReturnValue(window);

    window.selectDesktop(3);
    protectedTab = (await browser.openURL('http://secret.example.com'))!;
    await window.selectTab(protectedTab.tab.id);
    window.getDesktop(3)!.setPassword('s3cret');
    window.selectDesktop(2);
    window.selectDesktop(3);
  });

  describe('commands', () => {
    test('only whitelisted commands are allowed while locked', () => {
      expect(window.isCommandAllowed('new-tab')).toBe(false);
      expect(window.isCommandAllowed('close-tab')).toBe(false);
      expect(window.isCommandAllowed('next-desktop')).toBe(true);
      expect(window.isCommandAllowed('close-window')).toBe(true);
    });

    test('every command is allowed once unlocked', () => {
      window.unlockSelectedDesktop('s3cret');
      expect(window.isCommandAllowed('close-tab')).toBe(true);
    });

    test('performCommand ignores blocked commands', async () => {
      const close = vi.spyOn(browser, 'closeTab');

      await browser.performCommand(window, 'close-tab');

      expect(close).not.toHaveBeenCalled();
      expect(protectedTab.tab.isClosed).toBe(false);
    });

    test('performCommand runs allowed commands', async () => {
      await browser.performCommand(window, 'next-desktop');
      expect(window.selectedDesktop.id).toBe(4);
    });

    test('the command palette only lists allowed commands', () => {
      const triggers = getCommands(browser).map((c) => c.trigger);
      expect(triggers).toContain('next-desktop');
      expect(triggers).not.toContain('new-tab');
      expect(triggers).not.toContain('rename-desktop');
    });
  });

  describe('modals', () => {
    test('only whitelisted modals open while locked', () => {
      const open = vi.spyOn(window.modal, 'open');

      expect(window.openModal('new-tab')).toBe(false);
      expect(window.openModal('select-desktop')).toBe(true);

      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith('select-desktop', undefined);
    });

    test('a blocked modal left open is closed on entering a locked desktop', () => {
      window.unlockSelectedDesktop('s3cret');
      window.openModal('edit-url');
      window.selectDesktop(2);
      window.selectDesktop(3);

      window.closeBlockedModal();

      expect(window.modal.isOpen).toBe(false);
    });

    test('system modals are kept open', () => {
      window.modal.open('prompt-alert');

      window.closeBlockedModal();

      expect(window.modal.isOpen).toBe(true);
    });
  });

  describe('opening urls', () => {
    test('urls without a target go to the previous desktop', async () => {
      const result = await browser.openURL('http://external.example.com', { selectTab: true });

      expect(result!.desktop.id).toBe(2);
      expect(window.selectedDesktop.id).toBe(2);
    });

    test('current-tab does not navigate the hidden tab', async () => {
      const load = vi.spyOn(protectedTab.tab, 'loadURL');

      const result = await browser.openURL('http://other.example.com', {
        targetId: 'current-tab',
      });

      expect(load).not.toHaveBeenCalled();
      expect(result!.desktop.id).toBe(2);
    });

    test('an explicit desktop target is respected', async () => {
      const result = await browser.openURL('http://explicit.example.com', {
        targetId: 'desktop-3',
      });

      expect(result!.desktop.id).toBe(3);
    });

    test('urls stay on the locked desktop when no other desktop is unprotected', async () => {
      for (const desktop of window.desktops) {
        if (!desktop.isProtected) desktop.setPassword('other');
      }

      const result = await browser.openURL('http://external.example.com');

      expect(result!.desktop.id).toBe(3);
    });
  });

  describe('page dialogs and requests', () => {
    function ipcEvent() {
      return { returnValue: 'unset', sender: { getURL: () => 'http://secret.example.com' } };
    }

    test('alert, confirm and prompt from a locked desktop are dismissed', () => {
      const open = vi.spyOn(window.modal, 'open');
      const alertEvent = ipcEvent();
      const confirmEvent = ipcEvent();
      const promptEvent = ipcEvent();

      window.prompts.enqueue(
        new AlertPrompt(protectedTab, alertEvent as unknown as IpcMainEvent, 'secret'),
      );
      window.prompts.enqueue(
        new ConfirmPrompt(protectedTab, confirmEvent as unknown as IpcMainEvent, 'secret'),
      );
      window.prompts.enqueue(
        new PromptPrompt(protectedTab, promptEvent as unknown as IpcMainEvent, 'secret', ''),
      );

      expect(open).not.toHaveBeenCalled();
      expect(alertEvent.returnValue).toBeUndefined();
      expect(confirmEvent.returnValue).toBe(false);
      expect(promptEvent.returnValue).toBeNull();
      expect(window.prompts.current).toBeNull();
    });

    test('prompts from an unlocked desktop still show', () => {
      window.unlockSelectedDesktop('s3cret');
      const open = vi.spyOn(window.modal, 'open');

      window.prompts.enqueue(
        new AlertPrompt(protectedTab, ipcEvent() as unknown as IpcMainEvent, 'hello'),
      );

      expect(open).toHaveBeenCalledWith('prompt-alert', expect.anything());
    });

    function registerFakeTabEvents() {
      const handlers = new Map<string, (...args: unknown[]) => unknown>();
      let openHandler: ((details: unknown) => unknown) | null = null;
      const fakeTab = {
        id: protectedTab.tab.id,
        webContents: {
          on: (event: string, handler: (...args: unknown[]) => unknown) => {
            handlers.set(event, handler);
          },
          setWindowOpenHandler: (handler: (details: unknown) => unknown) => {
            openHandler = handler;
          },
        },
      } as unknown as Tab;
      registerTabEvents(browser, fakeTab);
      return { handlers, openHandler: openHandler! as (details: unknown) => unknown };
    }

    test('pages of a locked desktop cannot open tabs or windows', () => {
      const openURL = vi.spyOn(browser, 'openURL');
      const { openHandler } = registerFakeTabEvents();

      for (const disposition of ['foreground-tab', 'background-tab', 'new-window']) {
        const response = openHandler({
          url: 'http://popup.example.com',
          disposition,
          features: 'width=200',
        });
        expect(response).toEqual({ action: 'deny' });
      }

      expect(openURL).not.toHaveBeenCalled();
    });

    test('client certificate selection is cancelled for a locked desktop', () => {
      const open = vi.spyOn(window.modal, 'open');
      const { handlers } = registerFakeTabEvents();
      const callback = vi.fn();

      handlers.get('select-client-certificate')!(
        { preventDefault: () => undefined },
        'https://secret.example.com',
        [],
        callback,
      );

      expect(callback).toHaveBeenCalledWith(null);
      expect(open).not.toHaveBeenCalled();
    });

    test('permission requests from a locked desktop are denied without being stored', async () => {
      vi.spyOn(config, 'isStandardPermissions', 'get').mockReturnValue(false);
      vi.spyOn(permissions, 'get').mockReturnValue(null);
      const set = vi.spyOn(permissions, 'set');
      const open = vi.spyOn(window.modal, 'open');
      window.selectDesktop(2);

      let handler: ((...args: unknown[]) => Promise<void>) | null = null;
      const ses = {
        setDisplayMediaRequestHandler: () => undefined,
        on: () => undefined,
        setPermissionRequestHandler: (fn: (...args: unknown[]) => Promise<void>) => {
          handler = fn;
        },
        setPermissionCheckHandler: () => undefined,
        setDevicePermissionHandler: () => undefined,
      } as unknown as Session;
      registerSessionEvents(browser, ses);

      const callback = vi.fn();
      await handler!(
        {
          id: protectedTab.tab.webContentsId,
          getURL: () => 'https://secret.example.com/',
        },
        'geolocation',
        callback,
        { requestingUrl: 'https://secret.example.com/' },
      );

      expect(callback).toHaveBeenCalledWith(false);
      expect(set).not.toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();
      expect(window.selectedDesktop.id).toBe(2);
    });
  });
});

describe('Pending tab requests when a desktop locks again', () => {
  let browser: Browser;
  let window: Window;
  let protectedTab: IWinDesConTab;

  beforeEach(async () => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();

    window.selectDesktop(3);
    protectedTab = (await browser.openURL('http://secret.example.com'))!;
    await window.selectTab(protectedTab.tab.id);
    window.setDesktopPassword(3, 's3cret');
  });

  function leaveAndComeBack() {
    window.selectDesktop(1);
    window.closeBlockedModal();
  }

  test('a login modal of the relocked desktop is closed and cancelled', () => {
    const callback = vi.fn();
    protectedTab.tab.setBasicAuthCallback(callback);
    window.modal.open('login', { query: { tabId: protectedTab.tab.id.toString() } });

    leaveAndComeBack();

    expect(callback).toHaveBeenCalledWith();
    expect(protectedTab.tab.basicAuthCallback).toBeNull();
    expect(window.modal.isOpen).toBe(false);
  });

  test('a client certificate modal of the relocked desktop is closed and cancelled', () => {
    const callback = vi.fn();
    protectedTab.tab.setClientCertificates([[], callback]);
    window.modal.open('client-certificate', { query: { tabId: protectedTab.tab.id.toString() } });

    leaveAndComeBack();

    expect(callback).toHaveBeenCalledWith(null);
    expect(protectedTab.tab.clientCertificates).toBeNull();
    expect(window.modal.isOpen).toBe(false);
  });

  test('pending permission requests of the relocked desktop are denied', () => {
    const first = vi.fn();
    const second = vi.fn();
    protectedTab.tab.addPermissionRequest(['geolocation', 'secret.example.com', 'u', first]);
    protectedTab.tab.addPermissionRequest(['camera', 'secret.example.com', 'u', second]);
    window.modal.open('request-permission', {
      query: { tabId: protectedTab.tab.id.toString() },
    });

    leaveAndComeBack();

    expect(first).toHaveBeenCalledWith(false);
    expect(second).toHaveBeenCalledWith(false);
    expect(protectedTab.tab.requestPermission).toBeNull();
    expect(window.modal.isOpen).toBe(false);
  });

  test('requests of tabs on unlocked desktops are kept', async () => {
    window.selectDesktop(1);
    const visible = (await browser.openURL('http://visible.example.com'))!;
    const callback = vi.fn();
    visible.tab.setBasicAuthCallback(callback);
    window.modal.open('login', { query: { tabId: visible.tab.id.toString() } });

    window.closeBlockedModal();

    expect(callback).not.toHaveBeenCalled();
    expect(window.modal.isOpen).toBe(true);
  });

  test('an open alert of the relocked desktop is dismissed', () => {
    const event = { returnValue: 'unset', sender: { getURL: () => 'http://secret.example.com' } };
    window.prompts.enqueue(new AlertPrompt(protectedTab, event as unknown as IpcMainEvent, 'hi'));
    expect(window.prompts.current).not.toBeNull();

    leaveAndComeBack();

    expect(event.returnValue).toBeUndefined();
    expect(window.prompts.current).toBeNull();
    expect(window.modal.isOpen).toBe(false);
  });

  test('pending requests are cancelled on relock even when their modal is gone', () => {
    const login = vi.fn();
    const permission = vi.fn();
    protectedTab.tab.setBasicAuthCallback(login);
    protectedTab.tab.addPermissionRequest(['camera', 'secret.example.com', 'u', permission]);

    window.selectDesktop(1);

    expect(login).toHaveBeenCalledWith();
    expect(permission).toHaveBeenCalledWith(false);
    expect(protectedTab.tab.requestPermission).toBeNull();
  });

  test('tab lists are closed in every window when a desktop relocks', () => {
    const other = browser.createWindow(2);
    other.createDefaultDesktops();
    window.modal.open('select-tab');
    other.modal.open('open-closed');

    window.selectDesktop(1);

    expect(window.modal.isOpen).toBe(false);
    expect(other.modal.isOpen).toBe(false);
  });

  test('tab lists stay open when no desktop relocks', () => {
    window.selectDesktop(1);
    window.modal.open('select-tab');

    window.selectDesktop(2);

    expect(window.modal.isOpen).toBe(true);
  });

  test('dismissing an old prompt does not close a modal that replaced it', () => {
    const event = { returnValue: 'unset', sender: { getURL: () => 'http://secret.example.com' } };
    window.prompts.enqueue(new AlertPrompt(protectedTab, event as unknown as IpcMainEvent, 'hi'));
    const login = window.modal.open('login', { query: { tabId: '999' } });

    window.selectDesktop(1);
    window.closeBlockedModal();

    expect(event.returnValue).toBeUndefined();
    expect(window.prompts.current).toBeNull();
    expect(window.modal.modal).toBe(login);
  });
});
