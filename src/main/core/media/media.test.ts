import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { WebContents } from 'electron';
import { Browser, partitions, Window } from '@/core';
import type { ICallState, IWinDesConTab } from '~/types';

const CALL: ICallState = { microphone: 'on', camera: 'off' };

describe('MediaManager calls', () => {
  let browser: Browser;
  let window: Window;
  let callTab: IWinDesConTab;
  let otherTab: IWinDesConTab;

  beforeEach(async () => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1, { withDesktops: true });
    callTab = (await browser.openURL('http://call.example.com'))!;
    otherTab = (await browser.openURL('http://other.example.com'))!;
    await window.selectTab(otherTab.tab.id);
  });

  test('shows the call while another tab is selected', () => {
    browser.mediaManager.updateCall(callTab.tab.id, CALL);

    expect(browser.renderer.call(window)).toMatchObject({ tabId: callTab.tab.id, ...CALL });
  });

  test('hides the call while its own tab is selected', async () => {
    browser.mediaManager.updateCall(callTab.tab.id, CALL);
    await window.selectTab(callTab.tab.id);

    expect(browser.renderer.call(window)).toBeNull();
  });

  test('hides the call of a locked desktop', () => {
    browser.mediaManager.updateCall(callTab.tab.id, CALL);
    vi.spyOn(window, 'isDesktopLocked').mockReturnValue(true);

    expect(browser.renderer.call(window)).toBeNull();
  });

  test('falls back to an earlier call when the latest one is in the selected tab', () => {
    browser.mediaManager.updateCall(callTab.tab.id, CALL);
    browser.mediaManager.updateCall(otherTab.tab.id, CALL);

    expect(browser.renderer.call(window)?.tabId).toBe(callTab.tab.id);
  });

  test('forgets the call when it ends or its tab is closed', async () => {
    browser.mediaManager.updateCall(callTab.tab.id, CALL);
    browser.mediaManager.updateCall(callTab.tab.id, null);
    expect(browser.mediaManager.calls.size).toBe(0);

    browser.mediaManager.updateCall(callTab.tab.id, CALL);
    await browser.closeTab(callTab.tab.id);
    expect(browser.mediaManager.calls.size).toBe(0);
  });

  test('a call does not take the place of the playing media session', () => {
    for (const { tab } of [otherTab, callTab]) {
      browser.mediaManager.addSession(tab.id, {
        tabId: tab.id,
        favicon: null,
        wc: tab.webContents as WebContents,
        startedAt: 0,
      });
    }
    browser.mediaManager.updateCall(callTab.tab.id, CALL);

    expect(browser.mediaManager.lastSession?.tabId).toBe(otherTab.tab.id);
  });
});
