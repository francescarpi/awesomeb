import { expect, test, describe, beforeEach, vi } from 'vitest';
import type { WebContents } from 'electron';
import { Browser, partitions, Window, type IMediaSessionState } from '@/core';
import type { IWinDesConTab } from '~/types';
import { ChromeTabs } from '@/core/extensions/apis/tabs';
import type { IExtension } from '@/core/extensions/schemes';

describe('Locked desktop privacy', () => {
  let browser: Browser;
  let window: Window;
  let visibleTab: IWinDesConTab;
  let protectedTab: IWinDesConTab;

  beforeEach(async () => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();

    visibleTab = (await browser.openURL('http://visible.example.com'))!;
    window.selectDesktop(3);
    protectedTab = (await browser.openURL('http://secret.example.com'))!;
    await window.selectTab(protectedTab.tab.id);
    window.getDesktop(3)!.setPassword('s3cret');
    window.selectDesktop(1);
  });

  function sidebarTabIds(): number[] {
    return browser.renderer.tabContainers(window).flatMap((tc) => tc.tabs.map((t) => t.id));
  }

  test('sidebar data leaves out tabs of protected desktops', () => {
    expect(sidebarTabIds()).toEqual([visibleTab.tab.id]);
  });

  test('sidebar data leaves out the selected desktop while it is locked', () => {
    window.selectDesktop(3);
    expect(sidebarTabIds()).toEqual([visibleTab.tab.id]);
  });

  test('sidebar data includes the selected desktop once unlocked', () => {
    window.selectDesktop(3);
    window.unlockSelectedDesktop('s3cret');
    expect(sidebarTabIds()).toContain(protectedTab.tab.id);
  });

  test('tab container entities are empty while the selected desktop is locked', () => {
    window.selectDesktop(3);
    expect(browser.renderer.tabContainersEntities(window)).toEqual([]);

    window.unlockSelectedDesktop('s3cret');
    expect(browser.renderer.tabContainersEntities(window)).toHaveLength(1);
  });

  test('visibleSelectedTab is null while the selected desktop is locked', () => {
    window.selectDesktop(3);
    expect(window.selectedTab?.tab.id).toBe(protectedTab.tab.id);
    expect(window.visibleSelectedTab).toBeNull();

    window.unlockSelectedDesktop('s3cret');
    expect(window.visibleSelectedTab?.tab.id).toBe(protectedTab.tab.id);
  });

  test('tabs of a locked desktop are hidden', () => {
    window.selectDesktop(3);
    const setVisible = vi.spyOn(protectedTab.tab, 'setVisible');

    protectedTab.tab.checkVisibility(window);
    expect(setVisible).toHaveBeenLastCalledWith(false);

    window.unlockSelectedDesktop('s3cret');
    protectedTab.tab.checkVisibility(window);
    expect(setVisible).toHaveBeenLastCalledWith(true);
  });

  test('single tab refreshes are not sent for locked desktops', () => {
    const sendMessage = vi.spyOn(window, 'sendMessage');

    browser.toRenderer.refreshOneTab(window, protectedTab.desktop, protectedTab.tab);
    expect(sendMessage).not.toHaveBeenCalled();

    browser.toRenderer.refreshOneTab(window, visibleTab.desktop, visibleTab.tab);
    expect(sendMessage).toHaveBeenCalledWith('tabs:refresh-one', expect.anything());
  });

  test('url bar gets no tab data for a locked desktop', () => {
    const sendMessage = vi.spyOn(window, 'sendMessage');

    browser.toRenderer.refreshURLBar(window, protectedTab);

    expect(sendMessage).toHaveBeenCalledWith('urlbar:refresh', browser.renderer.urlBarData(null));
  });

  test('media session of a locked desktop is not shown', () => {
    const session: IMediaSessionState = {
      tabId: protectedTab.tab.id,
      favicon: null,
      wc: protectedTab.tab.webContents as WebContents,
      startedAt: Date.now(),
      data: { playbackState: 'playing', title: 'Secret song', artist: '', album: '' },
    };
    vi.spyOn(browser.mediaManager, 'lastSession', 'get').mockReturnValue(session);
    const send = vi.spyOn(window.webContents, 'send');

    browser.toRenderer.refreshMediaSession(window);

    expect(send).toHaveBeenCalledWith('media:session-update', null);
  });
});

describe('Locked desktop tabs in lists and navigation', () => {
  let browser: Browser;
  let window: Window;
  let visibleTab: IWinDesConTab;
  let protectedTab: IWinDesConTab;

  beforeEach(async () => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();

    visibleTab = (await browser.openURL('http://visible.example.com'))!;
    await window.selectTab(visibleTab.tab.id);
    window.selectDesktop(3);
    protectedTab = (await browser.openURL('http://secret.example.com'))!;
    await window.selectTab(protectedTab.tab.id);
    window.getDesktop(3)!.setPassword('s3cret');
    await window.selectTab(visibleTab.tab.id);
  });

  test('tab search entities leave out protected desktops', () => {
    const ids = browser.renderer.tabsEntities(window).map((e) => e.id);
    expect(ids).toEqual([visibleTab.tab.id.toString()]);
  });

  test('tab search entities include the unlocked selected desktop', () => {
    window.selectDesktop(3);
    window.unlockSelectedDesktop('s3cret');

    const ids = browser.renderer.tabsEntities(window).map((e) => e.id);
    expect(ids).toContain(protectedTab.tab.id.toString());
  });

  test('tab switcher leaves out protected desktops', () => {
    protectedTab.tab.resume();
    visibleTab.tab.resume();

    const ids = browser.renderer.tabSwitcherData(window).map((t) => t.id);
    expect(ids).toEqual([visibleTab.tab.id]);
  });

  test('next and previous tab skip protected desktops', () => {
    expect(window.getNextOrPreviousTabOfActiveDesktop('next')?.tab.id).toBe(visibleTab.tab.id);
    expect(window.getNextOrPreviousTabOfActiveDesktop('prev')?.tab.id).toBe(visibleTab.tab.id);
  });

  test('tabs requiring attention leave out protected desktops', () => {
    protectedTab.tab.setRequireAttention(true);
    expect(window.tabsRequireAttention).toEqual([]);
  });

  test('closed tabs of protected desktops are not offered to reopen', async () => {
    await browser.closeTab(protectedTab.tab.id);

    expect(browser.hasClosedTabs).toBe(true);
    expect(browser.hasAccessibleClosedTabs).toBe(false);
    expect(browser.mostRecentlyClosedTab).toBeNull();
    expect(browser.renderer.closedTabsEntities()).toEqual([]);
  });

  test('closed tabs of unprotected desktops are still offered', async () => {
    await browser.closeTab(visibleTab.tab.id);

    expect(browser.mostRecentlyClosedTab?.tab.id).toBe(visibleTab.tab.id);
    expect(browser.renderer.closedTabsEntities().map((e) => e.id)).toEqual([
      visibleTab.tab.id.toString(),
    ]);
  });

  test('extensions do not see tabs of protected desktops', async () => {
    const chromeTabs = new ChromeTabs(browser);
    const extension = { manifest: { permissions: ['tabs'] } } as unknown as IExtension;

    const all = await chromeTabs.query(window, extension, {});
    const current = await chromeTabs.query(window, extension, { currentWindow: true });

    expect(all.map((t) => t.id)).toEqual([visibleTab.tab.id]);
    expect(current.map((t) => t.id)).toEqual([visibleTab.tab.id]);
  });

  test('extensions get no current tab while the selected desktop is locked', async () => {
    window.selectDesktop(3);
    vi.spyOn(browser, 'selectedTab', 'get').mockReturnValue({ window, ...window.selectedTab! });

    const extension = { manifest: { permissions: ['tabs'] } } as unknown as IExtension;
    expect(await new ChromeTabs(browser).getCurrent(window, extension)).toBeUndefined();
  });
});
