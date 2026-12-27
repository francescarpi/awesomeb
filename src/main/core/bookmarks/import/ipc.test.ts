import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { Browser, partitions, type WelcomeWindow } from '@/core';
import { BOOKMARKS_BAR_ID } from '~/types';
import { setupBookmarksImportIPC } from './ipc';

type Handler = (event: IpcMainInvokeEvent, args: Record<string, unknown>) => Promise<unknown>;

const handlers = new Map<string, Handler>();
const eventFrom = (url: string) =>
  ({ sender: { id: 7, getURL: () => url } }) as unknown as IpcMainInvokeEvent;
const welcome = eventFrom('awesomeb-ui://app/welcome/');

describe('Bookmarks import IPC', () => {
  let browser: Browser;
  let home: string;
  let refreshMenu: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    handlers.clear();
    vi.spyOn(ipcMain, 'handle').mockImplementation((channel: string, fn: Handler) => {
      handlers.set(channel, fn);
    });
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'awesomeb-import-ipc-'));
    vi.spyOn(os, 'homedir').mockReturnValue(home);

    browser = new Browser();
    partitions.init();
    browser.setWelcomeWindow({ webContentsID: 7 } as unknown as WelcomeWindow);
    browser.bookmarks.update([]);
    refreshMenu = vi.spyOn(browser, 'refreshMainMenu').mockResolvedValue(undefined);
    setupBookmarksImportIPC(browser);
  });

  afterEach(() => {
    browser.bookmarks.update([]);
    vi.restoreAllMocks();
    fs.rmSync(home, { recursive: true, force: true });
  });

  function htmlFile(content: string): string {
    const file = path.join(home, 'bookmarks.html');
    fs.writeFileSync(file, content);
    vi.spyOn(dialog, 'showOpenDialog').mockResolvedValue({ canceled: false, filePaths: [file] });
    return file;
  }

  test('imports the chosen file into the store and refreshes the menu', async () => {
    htmlFile(
      '<DL><DT><H3 PERSONAL_TOOLBAR_FOLDER="true">Bar</H3><DL><DT><A HREF="https://a.com/">a</A></DL></DL>',
    );

    expect(await handlers.get('bookmarks:import-file')!(welcome, {})).toEqual({
      status: 'ok',
      added: 1,
    });
    expect(browser.bookmarks.bar.map(({ title }) => title)).toEqual(['a']);
    expect(refreshMenu).toHaveBeenCalledTimes(1);

    expect(await handlers.get('bookmarks:import-file')!(welcome, {})).toEqual({
      status: 'ok',
      added: 0,
    });
    expect(refreshMenu).toHaveBeenCalledTimes(1);
  });

  test('reports a wrong file, a file that macOS protects and a closed dialog', async () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin');
    const run = () => handlers.get('bookmarks:import-file')!(welcome, {});

    const file = htmlFile('<p>nothing</p>');
    expect(await run()).toEqual({ status: 'error' });

    vi.spyOn(fs.promises, 'readFile').mockRejectedValueOnce(
      Object.assign(new Error(file), { code: 'EPERM' }),
    );
    expect(await run()).toEqual({ status: 'no-access' });

    vi.spyOn(dialog, 'showOpenDialog').mockResolvedValue({ canceled: true, filePaths: [] });
    expect(await run()).toEqual({ status: 'canceled' });
    expect(browser.bookmarks.find(BOOKMARKS_BAR_ID)).toMatchObject({ children: [] });
  });

  test('does not read a path sent instead of a detected source', async () => {
    const file = htmlFile('<DL></DL>');

    expect(await handlers.get('bookmarks:import')!(welcome, { sourceId: file })).toEqual({
      status: 'error',
    });
  });

  test('rejects any other page', async () => {
    const other = eventFrom('https://example.com/');

    expect(await handlers.get('bookmarks:import-sources')!(other, {})).toBeUndefined();
    expect(await handlers.get('bookmarks:import-file')!(other, {})).toBeUndefined();
  });
});
