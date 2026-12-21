import { describe, expect, test, beforeEach, afterEach, vi } from 'vitest';
import { ipcMain, type IpcMain, type IpcMainInvokeEvent } from 'electron';
import { Browser, partitions, Window } from '@/core';
import type { UIView } from '@/ui';
import log from 'electron-log';
import { setupDesktopIPC } from './ipc';

type Handler = (event: IpcMainInvokeEvent, args: Record<string, unknown>) => Promise<unknown>;

const handlers = new Map<string, Handler>();

describe('setupDesktopIPC lock handlers', () => {
  let browser: Browser;
  let window: Window;

  beforeEach(() => {
    handlers.clear();
    const capture = ((channel: string, fn: Handler): IpcMain => {
      handlers.set(channel, fn);
      return ipcMain;
    }) as never;
    vi.spyOn(ipcMain, 'on').mockImplementation(capture);
    vi.spyOn(ipcMain, 'handle').mockImplementation(capture);

    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
    window.getDesktop(3)!.setPassword('s3cret');
    setupDesktopIPC(browser);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function eventFrom(senderId: number) {
    return {
      sender: { id: senderId, session: partitions.internal.ses },
    } as unknown as IpcMainInvokeEvent;
  }

  function call(channel: string, args: Record<string, unknown> = {}) {
    const senderId = window.getView<UIView>('desktop-lock')!.webContentsId;
    return handlers.get(channel)!(eventFrom(senderId), { winId: 1, ...args });
  }

  function callFromModal(channel: string, args: Record<string, unknown> = {}) {
    window.modal.open('desktop-password');
    return handlers.get(channel)!(eventFrom(window.modal.id!), { winId: 1, ...args });
  }

  test('desktops:get-lock-data describes the selected desktop', async () => {
    window.selectDesktop(2);
    window.selectDesktop(3);

    expect(await call('desktops:get-lock-data')).toEqual({
      visit: window.desktopVisit,
      desktopLabel: '3: Unnamed',
      canGoBack: true,
      theme: browser.renderer.theme(window.getDesktop(3)!),
      desktops: browser.renderer.desktops(window).filter((desk) => desk.id !== 3),
    });
  });

  test('desktops:get-lock-data reports no way back when every desktop is protected', async () => {
    for (const desktop of window.desktops) {
      if (!desktop.isProtected) desktop.setPassword('other');
    }
    window.selectDesktop(3);

    expect(await call('desktops:get-lock-data')).toMatchObject({ canGoBack: false });
  });

  test('desktops:unlock unlocks with the right password', async () => {
    window.selectDesktop(3);

    expect(await call('desktops:unlock', { password: 's3cret' })).toBe(true);
    expect(window.isSelectedDesktopLocked).toBe(false);
  });

  test('desktops:unlock waits before answering a wrong password', async () => {
    vi.useFakeTimers();
    window.selectDesktop(3);

    let settled = false;
    const result = call('desktops:unlock', { password: 'wrong' }).then((value) => {
      settled = true;
      return value;
    });

    await vi.advanceTimersByTimeAsync(100);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(500);
    expect(await result).toBe(false);
    expect(window.isSelectedDesktopLocked).toBe(true);
  });

  test('desktops:unlock rejects a non string password', async () => {
    vi.useFakeTimers();
    window.selectDesktop(3);

    const result = call('desktops:unlock', { password: 123 });
    await vi.advanceTimersByTimeAsync(600);

    expect(await result).toBe(false);
  });

  test('desktops:leave-locked goes back to the previous desktop', async () => {
    window.selectDesktop(2);
    window.selectDesktop(3);

    await call('desktops:leave-locked');

    expect(window.selectedDesktop.id).toBe(2);
  });

  test('lock handlers ignore senders other than the lock view', async () => {
    window.selectDesktop(3);

    const result = await handlers.get('desktops:unlock')!(eventFrom(-1), {
      winId: 1,
      password: 's3cret',
    });

    expect(result).toBeUndefined();
    expect(window.isSelectedDesktopLocked).toBe(true);
  });

  test('desktops:set-password protects a desktop', async () => {
    expect(await callFromModal('desktops:set-password', { desktopId: 2, password: 'pw' })).toBe(
      true,
    );
    expect(window.getDesktop(2)!.checkPassword('pw')).toBe(true);
  });

  test('desktops:set-password accepts the desktop id as a string', async () => {
    await callFromModal('desktops:set-password', { desktopId: '2', password: 'pw' });
    expect(window.getDesktop(2)!.isProtected).toBe(true);
  });

  test('desktops:set-password rejects empty or non string passwords', async () => {
    expect(await callFromModal('desktops:set-password', { desktopId: 2, password: '' })).toBe(
      false,
    );
    expect(await callFromModal('desktops:set-password', { desktopId: 2, password: 1 })).toBe(false);
    expect(window.getDesktop(2)!.isProtected).toBe(false);
  });

  test('desktops:set-password ignores senders other than the modal', async () => {
    const result = await handlers.get('desktops:set-password')!(eventFrom(-1), {
      winId: 1,
      desktopId: 2,
      password: 'pw',
    });

    expect(result).toBeUndefined();
    expect(window.getDesktop(2)!.isProtected).toBe(false);
  });

  test('desktops:remove-password removes it with the current password', async () => {
    expect(
      await callFromModal('desktops:remove-password', { desktopId: 3, password: 's3cret' }),
    ).toBe(true);
    expect(window.getDesktop(3)!.isProtected).toBe(false);
  });

  test('desktops:remove-password waits before answering a wrong password', async () => {
    vi.useFakeTimers();

    const result = callFromModal('desktops:remove-password', { desktopId: 3, password: 'no' });
    await vi.advanceTimersByTimeAsync(600);

    expect(await result).toBe(false);
    expect(window.getDesktop(3)!.isProtected).toBe(true);
  });

  test('password handlers never log the password', async () => {
    const debug = vi.spyOn(log.scope('IPCEventManager'), 'debug');
    window.selectDesktop(3);

    await call('desktops:unlock', { password: 's3cret' });
    await callFromModal('desktops:set-password', { desktopId: 2, password: 'n3w-pass' });
    await callFromModal('desktops:remove-password', { desktopId: 2, password: 'n3w-pass' });

    const logged = debug.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(logged).toContain('[desktops:unlock] received');
    expect(logged).not.toContain('s3cret');
    expect(logged).not.toContain('n3w-pass');
  });

  test('desktops:set-password does not replace an existing password', async () => {
    expect(await callFromModal('desktops:set-password', { desktopId: 3, password: 'pw' })).toBe(
      false,
    );
    expect(window.getDesktop(3)!.checkPassword('s3cret')).toBe(true);
  });
});
