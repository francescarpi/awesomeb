import { describe, expect, test, beforeEach, afterEach, vi } from 'vitest';
import { ipcMain, type IpcMain, type IpcMainInvokeEvent } from 'electron';
import { Browser, partitions, tabMarks, Window } from '@/core';
import type { IWinDesConTab } from '~/types';
import type { UIView } from '@/ui';
import { setupTabMarksIpc } from './ipc';

type Handler = (event: IpcMainInvokeEvent, args: Record<string, unknown>) => Promise<unknown>;

const handlers = new Map<string, Handler>();

describe('setupTabMarksIpc with protected desktops', () => {
  let browser: Browser;
  let window: Window;
  let visibleTab: IWinDesConTab;
  let protectedTab: IWinDesConTab;

  beforeEach(async () => {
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

    visibleTab = (await browser.openURL('http://visible.example.com'))!;
    window.selectDesktop(3);
    protectedTab = (await browser.openURL('http://secret.example.com'))!;
    await window.selectTab(protectedTab.tab.id);
    window.getDesktop(3)!.setPassword('s3cret');
    await window.selectTab(visibleTab.tab.id);

    tabMarks.deleteAll();
    tabMarks.add('v', visibleTab.tab.id, 'Visible');
    tabMarks.add('s', protectedTab.tab.id, 'Secret');

    setupTabMarksIpc(browser);
  });

  afterEach(() => {
    tabMarks.deleteAll();
    vi.restoreAllMocks();
  });

  function call(channel: string, args: Record<string, unknown> = {}) {
    const view = window.getView<UIView>('tab-marks')!;
    const event = {
      sender: { id: view.webContentsId, session: partitions.internal.ses },
    } as unknown as IpcMainInvokeEvent;
    return handlers.get(channel)!(event, { winId: 1, ...args });
  }

  test('tabmarks:get leaves out marks of protected desktops', async () => {
    const marks = (await call('tabmarks:get')) as { trigger: string }[];
    expect(marks.map((m) => m.trigger)).toEqual(['v']);
  });

  test('selecting a mark of a protected desktop does nothing', async () => {
    const selectTab = vi.spyOn(window, 'selectTab');

    await call('tabmarks:perform', { action: { id: 'select', trigger: 's' } });

    expect(selectTab).not.toHaveBeenCalled();
    expect(window.selectedDesktop.id).toBe(1);
  });

  test('marks cannot be added while the selected desktop is locked', async () => {
    window.selectDesktop(3);

    await call('tabmarks:perform', { action: { id: 'add', trigger: 'x' } });

    expect(tabMarks.get('x')).toBeNull();
  });
});
