import { describe, expect, test, beforeEach, afterEach, vi } from 'vitest';
import { ipcMain, type IpcMain, type IpcMainInvokeEvent } from 'electron';
import { Browser, partitions, visitHistory } from '@/core';
import type { IWinDesConTab } from '~/types';
import type { IHistoryItem } from './types';
import { setupVisitHistoryIPC } from './ipc';

type Handler = (event: IpcMainInvokeEvent, args: Record<string, unknown>) => Promise<unknown>;

const handlers = new Map<string, Handler>();

describe('visit-history:open', () => {
  let browser: Browser;
  let historyTab: IWinDesConTab;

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
    browser.createWindow(1).createDefaultDesktops();

    historyTab = (await browser.openURL('awesomeb://history/'))!;

    vi.spyOn(visitHistory, 'getAll').mockReturnValue([
      { url: 'https://visited.example.com/' } as IHistoryItem,
    ]);

    setupVisitHistoryIPC(browser);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function call(tab: IWinDesConTab, url: string) {
    const event = { sender: { id: tab.tab.webContentsId } } as unknown as IpcMainInvokeEvent;
    return handlers.get('visit-history:open')!(event, { url });
  }

  test('opens a visited URL in a new tab', async () => {
    const openURL = vi.spyOn(browser, 'openURL');

    await call(historyTab, 'https://visited.example.com/');

    expect(openURL).toHaveBeenCalledWith('https://visited.example.com/', {
      selectTab: true,
      targetId: `window-${historyTab.window.id}`,
    });
  });

  test('ignores URLs that are not in the history', async () => {
    const openURL = vi.spyOn(browser, 'openURL');

    await call(historyTab, 'https://unknown.example.com/');

    expect(openURL).not.toHaveBeenCalled();
  });
});
