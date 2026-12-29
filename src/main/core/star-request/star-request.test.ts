import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ipcMain, type IpcMainEvent } from 'electron';
import { config, type Browser } from '@/core';
import * as remoteDebugging from '@/core/automation/remote-debugging';
import * as paths from '@/paths';
import { scheduleStarRequest, setupStarRequestIPC, STAR_REQUEST_DELAY } from '.';

const REPO_URL = 'https://github.com/francescarpi/awesomeb';

function setup({ visible = false } = {}) {
  const session = {};
  const bw = Object.assign(new EventEmitter(), {
    isVisible: () => visible,
    isDestroyed: vi.fn(() => false),
  });
  const modal = {
    id: 50,
    isOpen: false,
    modal: { page: 'star-request' },
    close: vi.fn(),
  };
  const window = { id: 1, bw, modal, openModal: vi.fn() };
  const browser = {
    lastActiveWindow: window,
    getWindow: () => window,
    isInternalSession: (ses: unknown) => ses === session,
    openURL: vi.fn(),
  };
  return { browser: browser as unknown as Browser, openURL: browser.openURL, window, session };
}

beforeEach(() => {
  vi.useFakeTimers();
  config.set('starRequestSeen', false);
  vi.spyOn(paths, 'getRepoUrl').mockReturnValue(REPO_URL);
});

afterEach(() => {
  config.set('starRequestSeen', false);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('scheduleStarRequest', () => {
  test('waits until the window is shown', () => {
    const { browser, window } = setup();
    scheduleStarRequest(browser);
    vi.advanceTimersByTime(STAR_REQUEST_DELAY);
    expect(window.openModal).not.toHaveBeenCalled();

    window.bw.emit('show');
    vi.advanceTimersByTime(STAR_REQUEST_DELAY);
    expect(window.openModal).toHaveBeenCalledExactlyOnceWith('star-request', {
      query: { repoUrl: REPO_URL },
    });
    expect(config.getProperty('starRequestSeen')).toBe(false);
  });

  test('does not open once it has been closed', () => {
    config.set('starRequestSeen', true);
    const { browser, window } = setup({ visible: true });
    scheduleStarRequest(browser);
    vi.advanceTimersByTime(STAR_REQUEST_DELAY);
    expect(window.openModal).not.toHaveBeenCalled();
  });

  test('does not replace another dialog', () => {
    const { browser, window } = setup({ visible: true });
    scheduleStarRequest(browser);
    window.modal.isOpen = true;
    vi.advanceTimersByTime(STAR_REQUEST_DELAY);
    expect(window.openModal).not.toHaveBeenCalled();
  });

  test('does not open when an agent controls the browser', () => {
    vi.spyOn(remoteDebugging, 'isRemoteDebuggingEnabled').mockReturnValue(true);
    const { browser, window } = setup({ visible: true });
    scheduleStarRequest(browser);
    vi.advanceTimersByTime(STAR_REQUEST_DELAY);
    expect(window.openModal).not.toHaveBeenCalled();
  });
});

describe('star-request:close', () => {
  type Handler = (event: IpcMainEvent, args: Record<string, unknown>) => Promise<void>;

  function register(browser: Browser): Handler {
    let handler!: Handler;
    vi.spyOn(ipcMain, 'on').mockImplementation(((_channel: string, listener: Handler) => {
      handler = listener;
      return ipcMain;
    }) as unknown as typeof ipcMain.on);
    setupStarRequestIPC(browser);
    return handler;
  }

  const eventFrom = (id: number, session: object) =>
    ({ sender: { id, session, getURL: () => '' } }) as unknown as IpcMainEvent;

  test.each([true, false])('remembers the answer and closes (openRepo: %s)', async (openRepo) => {
    const { browser, openURL, window, session } = setup();
    await register(browser)(eventFrom(50, session), { winId: 1, openRepo });

    expect(config.getProperty('starRequestSeen')).toBe(true);
    expect(window.modal.close).toHaveBeenCalledOnce();
    expect(openURL).toHaveBeenCalledTimes(openRepo ? 1 : 0);
    if (openRepo) {
      expect(openURL).toHaveBeenCalledWith(REPO_URL, { selectTab: true, window });
    }
  });

  test('ignores other senders and other dialogs', async () => {
    const { browser, window, session } = setup();
    const handler = register(browser);
    await handler(eventFrom(51, session), { winId: 1, openRepo: false });
    window.modal.modal.page = 'about';
    await handler(eventFrom(50, session), { winId: 1, openRepo: false });

    expect(config.getProperty('starRequestSeen')).toBe(false);
    expect(window.modal.close).not.toHaveBeenCalled();
  });
});
