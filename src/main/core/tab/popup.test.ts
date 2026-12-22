import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { BrowserWindow, WindowOpenHandlerResponse } from 'electron';
import { Browser } from '@/core';
import { safeBrowsing } from '@/core/safe-browsing';
import { guardPopup, popupTitle } from './popup';

class FakeWebContents extends EventEmitter {
  openHandler: ((details: { url: string }) => WindowOpenHandlerResponse) | null = null;
  url = 'https://login.example.com/auth';
  title = 'Sign in';
  stop = vi.fn();
  setWindowOpenHandler(fn: (details: { url: string }) => WindowOpenHandlerResponse) {
    this.openHandler = fn;
  }
  isDestroyed() {
    return false;
  }
  getURL() {
    return this.url;
  }
  getTitle() {
    return this.title;
  }
}

class FakePopup extends EventEmitter {
  webContents = new FakeWebContents();
  destroyed = false;
  setTitle = vi.fn();
  destroy = vi.fn(() => {
    this.destroyed = true;
  });
  isDestroyed() {
    return this.destroyed;
  }
}

function navigationEvent() {
  return { preventDefault: vi.fn() };
}

describe('popupTitle', () => {
  test('puts the host before the page title', () => {
    expect(popupTitle('https://login.example.com/auth', 'Sign in')).toBe(
      'login.example.com — Sign in',
    );
  });

  test('shows only the host when the page has no title', () => {
    expect(popupTitle('https://login.example.com/auth', '')).toBe('login.example.com');
  });
});

describe('guardPopup', () => {
  let browser: Browser;
  let popup: FakePopup;
  let openURL: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    browser = new Browser();
    popup = new FakePopup();
    openURL = vi.spyOn(browser, 'openURL').mockResolvedValue(null);
    guardPopup(browser, popup as unknown as BrowserWindow);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('opens nested popups as tabs instead of new windows', () => {
    const result = popup.webContents.openHandler!({ url: 'https://ads.example.com/' });

    expect(result).toEqual({ action: 'deny' });
    expect(openURL).toHaveBeenCalledWith('https://ads.example.com/', { selectTab: true });
  });

  test('does not open internal pages from a popup', () => {
    popup.webContents.openHandler!({ url: 'awesomeb://settings/' });

    expect(openURL).not.toHaveBeenCalled();
  });

  test('closes the popup and opens a dangerous URL as a tab to show the warning', () => {
    vi.spyOn(safeBrowsing, 'check').mockReturnValue('blocklist');
    const event = navigationEvent();

    popup.webContents.emit('will-navigate', event, 'https://evil.example.com/');

    expect(event.preventDefault).toHaveBeenCalled();
    expect(popup.destroy).toHaveBeenCalled();
    expect(openURL).toHaveBeenCalledWith('https://evil.example.com/', { selectTab: true });
  });

  test('stops a dangerous navigation that cannot be cancelled', () => {
    vi.spyOn(safeBrowsing, 'check').mockReturnValue('blocklist');

    popup.webContents.emit('did-start-navigation', {
      url: 'https://evil.example.com/',
      isMainFrame: true,
      isSameDocument: false,
    });

    expect(popup.webContents.stop).toHaveBeenCalled();
    expect(popup.destroy).toHaveBeenCalled();
  });

  test('lets a safe navigation through', () => {
    vi.spyOn(safeBrowsing, 'check').mockReturnValue(null);
    const event = navigationEvent();

    popup.webContents.emit('will-navigate', event, 'https://login.example.com/next');

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(popup.destroy).not.toHaveBeenCalled();
  });

  test('shows the host of the page in the window title', () => {
    const event = navigationEvent();

    popup.emit('page-title-updated', event, 'Google Accounts');

    expect(event.preventDefault).toHaveBeenCalled();
    expect(popup.setTitle).toHaveBeenCalledWith('login.example.com — Sign in');
  });
});
