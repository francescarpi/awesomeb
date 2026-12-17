import { beforeAll, describe, expect, test, vi, beforeEach } from 'vitest';
import { clipboard, dialog, Notification } from 'electron';
import { Browser, partitions, Window } from '@/core';
import { initI18n } from '~/i18n';

beforeAll(async () => {
  await initI18n();
});
import * as windowMinimize from './window-minimize';
import * as windowMaximize from './window-maximize';
import * as windowClose from './window-close';
import * as windowToggleSidebar from './window-toggle-sidebar';
import * as windowToggleMaximizeArea from './window-toggle-maximize-area';
import * as desktopNext from './desktop-next';
import * as desktopPrev from './desktop-prev';
import * as desktopSelect from './desktop-select';
import * as desktopRename from './desktop-rename';
import * as desktopTheme from './desktop-theme';
import * as tabNew from './tab-new';
import * as tabNext from './tab-next';
import * as tabPrev from './tab-prev';
import * as tabSuspend from './tab-suspend';
import * as tabContainerSelectByIndex from './tabcontainer-select-by-index';
import * as tabSelect from './tab-select';
import * as tabClose from './tab-close';
import * as tabCloseChildren from './tab-close-children';
import * as tabDuplicate from './tab-duplicate';
import * as tabToggleTag from './tab-toggle-tag';
import * as tabReload from './tab-reload';
import * as tabHistoryBack from './tab-history-back';
import * as tabHistoryForward from './tab-history-forward';
import * as tabHistoryGoTo from './tab-history-go-to';
import * as urlEdit from './url-edit';
import * as urlCopy from './url-copy';
import * as tabcontainerMoveUp from './tabcontainer-move-up';
import * as tabcontainerMoveDown from './tabcontainer-move-down';
import * as appCheckForUpdates from './app-check-for-updates';
import * as tabOpenFile from './tab-open-file';

describe('Commands', () => {
  let browser: Browser;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    const window = browser.createWindow(1);
    window.createDefaultDesktops();
  });

  describe('Window Commands', () => {
    test('window-minimize: should minimize the window', async () => {
      const window = browser.activeWindow!;
      // Add missing methods to the mock
      window.bw.minimize = vi.fn();
      const minimizeSpy = vi.spyOn(window.bw, 'minimize');

      await browser.performCommand(window, windowMinimize.TRIGGER);

      expect(minimizeSpy).toHaveBeenCalled();
    });

    test('window-maximize: should maximize the window when not maximized', async () => {
      const window = browser.activeWindow!;
      // Add missing methods to the mock
      window.bw.maximize = vi.fn();
      window.bw.unmaximize = vi.fn();
      window.bw.isMaximized = vi.fn().mockReturnValue(false);
      const maximizeSpy = vi.spyOn(window.bw, 'maximize');

      await browser.performCommand(window, windowMaximize.TRIGGER);

      expect(maximizeSpy).toHaveBeenCalled();
    });

    test('window-maximize: should unmaximize the window when already maximized', async () => {
      const window = browser.activeWindow!;
      // Add missing methods to the mock
      window.bw.maximize = vi.fn();
      window.bw.unmaximize = vi.fn();
      window.bw.isMaximized = vi.fn().mockReturnValue(true);
      const unmaximizeSpy = vi.spyOn(window.bw, 'unmaximize');

      await browser.performCommand(window, windowMaximize.TRIGGER);

      expect(unmaximizeSpy).toHaveBeenCalled();
    });

    test('window-close: should close the window', async () => {
      const window = browser.activeWindow!;
      const closeSpy = vi.spyOn(window.bw, 'close');

      await browser.performCommand(window, windowClose.TRIGGER);

      expect(closeSpy).toHaveBeenCalled();
    });

    test('window-toggle-sidebar: should toggle the sidebar visibility', async () => {
      const window = browser.activeWindow!;
      const toggleSpy = vi.spyOn(window, 'toggleSidebar');

      await browser.performCommand(window, windowToggleSidebar.TRIGGER);

      expect(toggleSpy).toHaveBeenCalled();
    });

    test('window-toggle-maximize-area: should toggle maximize area', async () => {
      const window = browser.activeWindow!;
      const toggleSpy = vi.spyOn(window, 'toggleMaximizeArea');

      await browser.performCommand(window, windowToggleMaximizeArea.TRIGGER);

      expect(toggleSpy).toHaveBeenCalled();
    });
  });

  describe('Desktop Commands', () => {
    test('desktop-next: should switch to next desktop', async () => {
      const window = browser.activeWindow!;
      const selectSpy = vi.spyOn(window, 'selectDesktop');

      await browser.performCommand(window, desktopNext.TRIGGER);

      expect(selectSpy).toHaveBeenCalledWith('next');
    });

    test('desktop-prev: should switch to previous desktop', async () => {
      const window = browser.activeWindow!;
      const selectSpy = vi.spyOn(window, 'selectDesktop');

      await browser.performCommand(window, desktopPrev.TRIGGER);

      expect(selectSpy).toHaveBeenCalledWith('prev');
    });

    test('desktop-select: should switch to a specific desktop', async () => {
      const window = browser.activeWindow!;
      const desktop = window.desktops[0];
      const selectSpy = vi.spyOn(window, 'selectDesktop');

      await browser.performCommand(window, desktopSelect.TRIGGER, {
        desktopId: desktop.id,
      });

      expect(selectSpy).toHaveBeenCalledWith(desktop.id);
    });

    test('desktop-rename: should rename a desktop', async () => {
      const window = browser.activeWindow!;
      const desktop = window.desktops[0];
      const setNameSpy = vi.spyOn(desktop, 'setName');
      const shortName = 'Work';
      const longName = 'Work Space';

      await browser.performCommand(window, desktopRename.TRIGGER, {
        desktopId: desktop.id,
        shortName,
        longName,
      });

      expect(setNameSpy).toHaveBeenCalledWith(shortName, longName);
    });

    test('desktop-rename: should handle non-existent desktop gracefully', async () => {
      const window = browser.activeWindow!;

      await browser.performCommand(window, desktopRename.TRIGGER, {
        desktopId: 999,
        name: 'Test',
      });

      // Should not throw an error
      expect(true).toBe(true);
    });

    test('desktop-theme: should change desktop theme', async () => {
      const window = browser.activeWindow!;
      const desktop = window.desktops[0];
      const setThemeSpy = vi.spyOn(desktop, 'setTheme');

      await browser.performCommand(window, desktopTheme.TRIGGER, {
        desktopId: desktop.id,
        themeName: 'dark',
      });

      expect(setThemeSpy).toHaveBeenCalled();
    });

    test('desktop-theme: should handle non-existent desktop gracefully', async () => {
      const window = browser.activeWindow!;

      await browser.performCommand(window, desktopTheme.TRIGGER, {
        desktopId: 999,
        themeName: 'dark',
      });

      // Should not throw an error
      expect(true).toBe(true);
    });
  });

  describe('Tab Commands', () => {
    test('tab-new: should open a new tab', async () => {
      const window = browser.activeWindow!;
      const openURLSpy = vi.spyOn(browser, 'openURL');
      const closeModalSpy = vi.spyOn(window.modal, 'close');

      await browser.performCommand(window, tabNew.TRIGGER, {
        query: 'https://example.com',
        partitionId: 'default',
        searchEngineCode: 'google',
        targetId: 'active-desktop',
      });

      expect(closeModalSpy).toHaveBeenCalled();
      expect(openURLSpy).toHaveBeenCalledWith('https://example.com', {
        partitionId: 'default',
        searchEngineCode: 'google',
        targetId: 'active-desktop',
        selectTab: true,
      });
    });

    test('tab-next: should switch to next tab', async () => {
      const window = browser.activeWindow!;
      const selectSpy = vi.spyOn(window, 'selectTab');

      await browser.performCommand(window, tabNext.TRIGGER);

      expect(selectSpy).toHaveBeenCalledWith('next', { sameDesktop: true });
    });

    test('tab-prev: should switch to previous tab', async () => {
      const window = browser.activeWindow!;
      const selectSpy = vi.spyOn(window, 'selectTab');

      await browser.performCommand(window, tabPrev.TRIGGER);

      expect(selectSpy).toHaveBeenCalledWith('prev', { sameDesktop: true });
    });

    test('tab-next: navigates into child tab containers in DFS pre-order', async () => {
      const window = browser.activeWindow!;
      const p1 = await browser.openURL('http://p1.com', { selectTab: true });
      const p2 = await browser.openURL('http://p2.com', { selectTab: true });
      const c1 = await browser.openURL('http://c1.com', {
        parentTabContainer: p2!.tabContainer,
        selectTab: true,
      });

      // Currently c1 is selected. Reset selection to p1 to start the navigation
      // from the first parent, then go next twice and verify we reach p2 and c1.
      window.selectedDesktop!.selectTabContainer(p1!.tabContainer.id);
      p1!.tabContainer.selectTab(p1!.tab.id);

      await browser.performCommand(window, tabNext.TRIGGER);
      expect(window.selectedDesktop!.selectedTabContainer?.selectedTab?.id).toBe(p2!.tab.id);

      await browser.performCommand(window, tabNext.TRIGGER);
      expect(window.selectedDesktop!.selectedTabContainer?.selectedTab?.id).toBe(c1!.tab.id);
    });

    test('tab-prev: navigates from child back to parent', async () => {
      const window = browser.activeWindow!;
      const p2 = await browser.openURL('http://p2.com', { selectTab: true });
      await browser.openURL('http://c1.com', {
        parentTabContainer: p2!.tabContainer,
        selectTab: true,
      });

      // Currently c1 (child) is selected. Go prev once and verify we land on p2.
      await browser.performCommand(window, tabPrev.TRIGGER);
      expect(window.selectedDesktop!.selectedTabContainer?.selectedTab?.id).toBe(p2!.tab.id);
    });

    test('tab-select: should select a specific tab', async () => {
      const window = browser.activeWindow!;
      browser.openURL('https://example.com');
      const desktop = window.selectedDesktop!;
      const tab = desktop.tabContainers[0].tabs[0];
      const selectSpy = vi.spyOn(window, 'selectTab');

      await browser.performCommand(window, tabSelect.TRIGGER, {
        tabId: tab.id,
      });

      expect(selectSpy).toHaveBeenCalledWith(tab.id);
    });

    test('tab-select: should handle non-existent tab gracefully', async () => {
      const window = browser.activeWindow!;

      await browser.performCommand(window, tabSelect.TRIGGER, {
        tabId: 999,
      });

      // Should not throw an error
      expect(true).toBe(true);
    });

    test('tab-close: should close the active tab', async () => {
      const window = browser.activeWindow!;
      const result = browser.openURL('https://example.com');

      // Get the created tab directly
      expect(result).not.toBeNull();
      const desktop = window.selectedDesktop!;
      const tabContainer = desktop.tabContainers[0];
      const tab = tabContainer.tabs[0];

      // Select the tab to make it active
      await window.selectTab(tab.id);

      const closeTabSpy = vi.spyOn(browser, 'closeTab');

      // Pass empty object as params since command expects it
      await browser.performCommand(window, tabClose.TRIGGER, {});

      expect(closeTabSpy).toHaveBeenCalledWith(tab.id, { emit: false });
    });

    test('tab-close: should close a specific tab by ID', async () => {
      const window = browser.activeWindow!;
      browser.openURL('https://example.com');
      browser.openURL('https://example2.com');
      const desktop = window.selectedDesktop!;
      const tab = desktop.tabContainers[0].tabs[0];
      const closeTabSpy = vi.spyOn(browser, 'closeTab');

      await browser.performCommand(window, tabClose.TRIGGER, {
        tabId: tab.id,
      });

      expect(closeTabSpy).toHaveBeenCalledWith(tab.id, { emit: false });
    });

    test('tab-close: should handle non-existent tab gracefully', async () => {
      const window = browser.activeWindow!;
      browser.openURL('https://example.com');

      await browser.performCommand(window, tabClose.TRIGGER, {
        tabId: 999,
      });

      // Should not throw an error
      expect(true).toBe(true);
    });

    test('tab-close: should select the previous tab, not the closed one', async () => {
      const window = browser.activeWindow!;
      const first = await browser.openURL('https://first.com');
      const second = await browser.openURL('https://second.com');

      expect(first).not.toBeNull();
      expect(second).not.toBeNull();

      await window.selectTab(first!.tab.id);
      await new Promise((resolve) => setTimeout(resolve, 10));
      await window.selectTab(second!.tab.id);
      await new Promise((resolve) => setTimeout(resolve, 10));

      await browser.performCommand(window, tabClose.TRIGGER, {
        tabId: second!.tab.id,
      });

      expect(window.selectedTab?.tab.id).toBe(first!.tab.id);
    });

    test('tab-close: should refresh once through the selection, without an intermediate tab-did-close', async () => {
      const window = browser.activeWindow!;
      const first = await browser.openURL('https://first.com');
      const second = await browser.openURL('https://second.com');

      await window.selectTab(first!.tab.id);
      await new Promise((resolve) => setTimeout(resolve, 10));
      await window.selectTab(second!.tab.id);
      await new Promise((resolve) => setTimeout(resolve, 10));

      const events: string[] = [];
      const onClose = () => events.push('close');
      const onSelect = () => events.push('select');
      browser.eventsChannel.on('window:tab-did-close', onClose);
      browser.eventsChannel.on('window:selected-tab-did-change', onSelect);

      await browser.performCommand(window, tabClose.TRIGGER, {
        tabId: second!.tab.id,
      });

      browser.eventsChannel.off('window:tab-did-close', onClose);
      browser.eventsChannel.off('window:selected-tab-did-change', onSelect);

      expect(events).toEqual(['select']);
    });

    test('tab-close: should emit tab-did-close when there is no tab left to select', async () => {
      const window = browser.activeWindow!;
      for (const conTab of window.tabs) {
        if (!conTab.tab.isClosed) {
          await browser.closeTab(conTab.tab.id, { emit: false });
        }
      }
      const only = await browser.openURL('https://only.com', { selectTab: true });

      const onClose = vi.fn();
      browser.eventsChannel.on('window:tab-did-close', onClose);

      await browser.performCommand(window, tabClose.TRIGGER, { tabId: only!.tab.id });

      browser.eventsChannel.off('window:tab-did-close', onClose);

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    test('tab-close: should pick another tab when the fallback is a private child removed by the cascade', async () => {
      const window = browser.activeWindow!;
      const other = await browser.openURL('https://other.com');
      const parent = await browser.openURL('https://parent.com');
      const privateChild = await browser.openURL('https://private-child.com', {
        parentTabContainer: parent!.tabContainer,
        partitionId: partitions.private.id,
      });

      await window.selectTab(other!.tab.id);
      await new Promise((resolve) => setTimeout(resolve, 10));
      await window.selectTab(privateChild!.tab.id);
      await new Promise((resolve) => setTimeout(resolve, 10));
      await window.selectTab(parent!.tab.id);
      await new Promise((resolve) => setTimeout(resolve, 10));

      const onSelect = vi.fn();
      browser.eventsChannel.on('window:selected-tab-did-change', onSelect);

      await browser.performCommand(window, tabClose.TRIGGER, { tabId: parent!.tab.id });

      browser.eventsChannel.off('window:selected-tab-did-change', onSelect);

      expect(browser.getTab(privateChild!.tab.id)).toBeNull();
      expect(window.selectedTab?.tab.id).toBe(other!.tab.id);
      expect(onSelect).toHaveBeenCalledTimes(1);
    });

    test('tab-close: should select and refresh in the window that owns the tab', async () => {
      const commandWindow = browser.activeWindow!;
      const ownerWindow = browser.createWindow(2, { withDesktops: true });
      const first = await browser.openURL('https://first.com', {
        targetId: 'window-2',
        selectTab: true,
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
      const second = await browser.openURL('https://second.com', {
        targetId: 'window-2',
        selectTab: true,
      });

      const selectedIn: Window[] = [];
      const onSelect = (win: Window) => selectedIn.push(win);
      browser.eventsChannel.on('window:selected-tab-did-change', onSelect);

      await browser.performCommand(commandWindow, tabClose.TRIGGER, { tabId: second!.tab.id });

      browser.eventsChannel.off('window:selected-tab-did-change', onSelect);

      expect(ownerWindow.selectedTab?.tab.id).toBe(first!.tab.id);
      expect(selectedIn).toEqual([ownerWindow]);
    });

    test('tab-close-children: should close child tabs and keep the parent selected', async () => {
      const window = browser.activeWindow!;
      const parent = await browser.openURL('https://parent.com', { selectTab: true });
      const firstChild = await browser.openURL('https://child-1.com', {
        parentTabContainer: parent!.tabContainer,
      });
      const secondChild = await browser.openURL('https://child-2.com', {
        parentTabContainer: parent!.tabContainer,
      });

      await window.selectTab(parent!.tab.id);

      const closeTabSpy = vi.spyOn(browser, 'closeTab');
      const closeEventSpy = vi.fn();
      browser.eventsChannel.on('window:tab-did-close', closeEventSpy);

      await browser.performCommand(window, tabCloseChildren.TRIGGER, {
        tabContainerId: parent!.tabContainer.id,
      });

      expect(closeTabSpy).toHaveBeenCalledWith(firstChild!.tab.id, { emit: false });
      expect(closeTabSpy).toHaveBeenCalledWith(secondChild!.tab.id, { emit: false });
      expect(firstChild!.tab.isClosed).toBe(true);
      expect(secondChild!.tab.isClosed).toBe(true);
      expect(window.selectedTab?.tab.id).toBe(parent!.tab.id);
      expect(closeEventSpy).toHaveBeenCalledTimes(1);
      expect(closeEventSpy).toHaveBeenCalledWith(window);
    });

    test('tab-duplicate: should forward partitionId to duplicateTab (issue #200)', async () => {
      const window = browser.activeWindow!;
      const result = browser.openURL('http://example.com', {
        partitionId: partitions.private.id,
      });
      expect(result).not.toBeNull();
      const sourceTab = window.selectedDesktop!.tabContainers[0].tabs[0];

      const duplicateSpy = vi.spyOn(browser, 'duplicateTab');

      await browser.performCommand(window, tabDuplicate.TRIGGER, {
        tabId: sourceTab.id,
        targetId: 'current-desktop-window',
        partitionId: sourceTab.partition.id,
      });

      expect(duplicateSpy).toHaveBeenCalledWith(
        sourceTab.id,
        expect.objectContaining({
          partitionId: partitions.private.id,
          targetId: 'current-desktop-window',
          selectTab: true,
        }),
      );
    });

    test('tab-suspend: should suspend the active tab', async () => {
      const window = browser.activeWindow!;
      const result = browser.openURL('https://example.com');

      // Get the created tab directly
      expect(result).not.toBeNull();
      const desktop = window.selectedDesktop!;
      const tabContainer = desktop.tabContainers[0];
      const tab = tabContainer.tabs[0];

      // Select the tab to make it active
      await window.selectTab(tab.id);

      const suspendTabSpy = vi.spyOn(window, 'suspendTab');

      // Pass empty object as params since command expects it
      await browser.performCommand(window, tabSuspend.TRIGGER, {});

      expect(suspendTabSpy).toHaveBeenCalledWith(tab.id);
    });

    test('tab-suspend: should suspend a specific tab by ID', async () => {
      const window = browser.activeWindow!;
      browser.openURL('https://example.com');
      browser.openURL('https://example2.com');
      const desktop = window.selectedDesktop!;
      const tab = desktop.tabContainers[0].tabs[0];
      const suspendTabSpy = vi.spyOn(window, 'suspendTab');

      await browser.performCommand(window, tabSuspend.TRIGGER, {
        tabId: tab.id,
      });

      expect(suspendTabSpy).toHaveBeenCalledWith(tab.id);
    });

    test('tab-suspend: should handle non-existent tab gracefully', async () => {
      const window = browser.activeWindow!;
      browser.openURL('https://example.com');

      await browser.performCommand(window, tabSuspend.TRIGGER, {
        tabId: 999,
      });

      // Should not throw an error
      expect(true).toBe(true);
    });
  });

  describe('Tag Commands', () => {
    test('toggle-tab-tag: should add the tag to the tab when it does not have it', async () => {
      const window = browser.activeWindow!;
      browser.openURL('https://example.com');
      const desktop = window.selectedDesktop!;
      const tab = desktop.tabContainers[0].tabs[0];

      await browser.performCommand(window, tabToggleTag.TRIGGER, {
        tabId: tab.id,
        tagId: 'tag-1',
      });

      expect(browser.tabTags.get(tab.id)).toEqual(['tag-1']);
    });

    test('toggle-tab-tag: should remove the tag from the tab when it already has it', async () => {
      const window = browser.activeWindow!;
      browser.openURL('https://example.com');
      const desktop = window.selectedDesktop!;
      const tab = desktop.tabContainers[0].tabs[0];

      browser.tabTags.assign(tab.id, 'tag-1');

      await browser.performCommand(window, tabToggleTag.TRIGGER, {
        tabId: tab.id,
        tagId: 'tag-1',
      });

      expect(browser.tabTags.get(tab.id)).toEqual([]);
    });

    test('toggle-tab-tag: should do nothing without a tag id', async () => {
      const window = browser.activeWindow!;
      browser.openURL('https://example.com');
      const desktop = window.selectedDesktop!;
      const tab = desktop.tabContainers[0].tabs[0];

      await browser.performCommand(window, tabToggleTag.TRIGGER, { tabId: tab.id });

      expect(browser.tabTags.get(tab.id)).toEqual([]);
    });

    test('toggle-tab-tag: should not be listed in the command palette', () => {
      expect(
        tabToggleTag.Command.visible!({
          browser,
          window: null,
          desktop: null,
          tabContainer: null,
          tab: null,
        }),
      ).toBe(false);
    });

    test('toggle-tab-tag: should refresh the tab containers', async () => {
      const window = browser.activeWindow!;
      browser.openURL('https://example.com');
      const desktop = window.selectedDesktop!;
      const tab = desktop.tabContainers[0].tabs[0];

      const refreshSpy = vi
        .spyOn(browser.toRenderer, 'refreshTabContainers')
        .mockImplementation(() => {});

      await browser.performCommand(window, tabToggleTag.TRIGGER, {
        tabId: tab.id,
        tagId: 'tag-1',
      });

      expect(refreshSpy).toHaveBeenCalledWith(window);
    });
  });

  describe('Tab Container Commands', () => {
    test('tabcontainer-select-by-index: should select tab container by index', async () => {
      const window = browser.activeWindow!;
      browser.openURL('https://example.com');
      browser.openURL('https://example2.com');
      const desktop = window.selectedDesktop!;
      const tabContainer = desktop.tabContainers[0];
      tabContainer.selectTab(tabContainer.tabs[0].id);
      const tab = tabContainer.selectedTab;
      const selectTabSpy = vi.spyOn(window, 'selectTab');

      await browser.performCommand(window, tabContainerSelectByIndex.TRIGGER, {
        index: 1,
      });

      expect(selectTabSpy).toHaveBeenCalledWith(tab?.id);
    });

    test('tabcontainer-select-by-index: should handle invalid index gracefully', async () => {
      const window = browser.activeWindow!;
      browser.openURL('https://example.com');

      await browser.performCommand(window, tabContainerSelectByIndex.TRIGGER, {
        index: 999,
      });

      // Should not throw an error
      expect(true).toBe(true);
    });

    test('tabcontainer-select-by-index: should handle tab container without selected tab', async () => {
      const window = browser.activeWindow!;
      browser.openURL('https://example.com');
      const desktop = window.selectedDesktop!;
      const tabContainer = desktop.tabContainers[0];

      // Mock scenario where tab container has no selected tab
      vi.spyOn(tabContainer, 'selectedTab', 'get').mockReturnValue(null);

      await browser.performCommand(window, tabContainerSelectByIndex.TRIGGER, {
        index: 1,
      });

      // Should not throw an error
      expect(true).toBe(true);
    });

    test('move-tab-container-up: reorders the selected tab container up in the list', async () => {
      const window = browser.activeWindow!;
      const a = await browser.openURL('https://a.com', { selectTab: true });
      const b = await browser.openURL('https://b.com', { selectTab: true });
      const desktop = window.selectedDesktop!;

      expect(desktop.tabContainers.map((tc) => tc.id)).toEqual([
        a!.tabContainer.id,
        b!.tabContainer.id,
      ]);

      await browser.performCommand(window, tabcontainerMoveUp.TRIGGER, {});

      expect(desktop.tabContainers.map((tc) => tc.id)).toEqual([
        b!.tabContainer.id,
        a!.tabContainer.id,
      ]);
    });

    test('move-tab-container-down: reorders the selected tab container down in the list', async () => {
      const window = browser.activeWindow!;
      const a = await browser.openURL('https://a.com', { selectTab: true });
      const b = await browser.openURL('https://b.com', { selectTab: true });
      const desktop = window.selectedDesktop!;

      expect(desktop.tabContainers.map((tc) => tc.id)).toEqual([
        a!.tabContainer.id,
        b!.tabContainer.id,
      ]);

      // After both opens, b is the selected one (at the bottom). Move it down
      // → it's already at the bottom, so it's a no-op. Re-select a, then move
      // it down.
      desktop.selectTabContainer(a!.tabContainer.id);
      await browser.performCommand(window, tabcontainerMoveDown.TRIGGER, {});

      expect(desktop.tabContainers.map((tc) => tc.id)).toEqual([
        b!.tabContainer.id,
        a!.tabContainer.id,
      ]);
    });
  });

  describe('Navigation Commands', () => {
    const setupTab = (browserInstance: Browser) => {
      const window = browserInstance.activeWindow!;
      const result = browserInstance.openURL('https://example.com');
      expect(result).not.toBeNull();
      const tab = window.selectedDesktop!.tabContainers[0].tabs[0];
      return { window, tab };
    };

    test('edit-url: should call clearFailLoad, cleanCertificateError, setLoading(false), loadURL in correct order (issue #201)', async () => {
      const { window, tab } = setupTab(browser);

      const clearFailLoadSpy = vi.spyOn(tab, 'clearFailLoad');
      const cleanCertSpy = vi.spyOn(tab, 'cleanCertificateError');
      const setLoadingSpy = vi.spyOn(tab, 'setLoading');
      const loadURLSpy = vi.spyOn(tab, 'loadURL');

      await browser.performCommand(window, urlEdit.TRIGGER, {
        tabId: tab.id,
        url: 'https://google.com',
      });

      expect(clearFailLoadSpy).toHaveBeenCalledTimes(1);
      expect(cleanCertSpy).toHaveBeenCalledTimes(1);
      expect(setLoadingSpy).toHaveBeenCalledTimes(1);
      expect(setLoadingSpy).toHaveBeenCalledWith(false);
      expect(loadURLSpy).toHaveBeenCalledTimes(1);
      expect(loadURLSpy).toHaveBeenCalledWith('https://google.com');

      expect(clearFailLoadSpy.mock.invocationCallOrder[0]).toBeLessThan(
        cleanCertSpy.mock.invocationCallOrder[0],
      );
      expect(cleanCertSpy.mock.invocationCallOrder[0]).toBeLessThan(
        setLoadingSpy.mock.invocationCallOrder[0],
      );
      expect(setLoadingSpy.mock.invocationCallOrder[0]).toBeLessThan(
        loadURLSpy.mock.invocationCallOrder[0],
      );
    });

    test('edit-url: should handle non-existent tab gracefully', async () => {
      const window = browser.activeWindow!;

      await browser.performCommand(window, urlEdit.TRIGGER, {
        tabId: 999,
        url: 'https://google.com',
      });

      expect(true).toBe(true);
    });

    test('reload-tab: should call clearFailLoad, cleanCertificateError, setLoading(false), reload in correct order', async () => {
      const { window, tab } = setupTab(browser);

      const clearFailLoadSpy = vi.spyOn(tab, 'clearFailLoad');
      const cleanCertSpy = vi.spyOn(tab, 'cleanCertificateError');
      const setLoadingSpy = vi.spyOn(tab, 'setLoading');
      const reloadSpy = vi.spyOn(tab, 'reload');

      await browser.performCommand(window, tabReload.TRIGGER, { tabId: tab.id });

      expect(clearFailLoadSpy).toHaveBeenCalledTimes(1);
      expect(cleanCertSpy).toHaveBeenCalledTimes(1);
      expect(setLoadingSpy).toHaveBeenCalledTimes(1);
      expect(setLoadingSpy).toHaveBeenCalledWith(false);
      expect(reloadSpy).toHaveBeenCalledTimes(1);

      expect(clearFailLoadSpy.mock.invocationCallOrder[0]).toBeLessThan(
        cleanCertSpy.mock.invocationCallOrder[0],
      );
      expect(cleanCertSpy.mock.invocationCallOrder[0]).toBeLessThan(
        setLoadingSpy.mock.invocationCallOrder[0],
      );
      expect(setLoadingSpy.mock.invocationCallOrder[0]).toBeLessThan(
        reloadSpy.mock.invocationCallOrder[0],
      );
    });

    test('reload-tab: should reload the active tab when no tabId is provided', async () => {
      const { window, tab } = setupTab(browser);
      await window.selectTab(tab.id);

      const reloadSpy = vi.spyOn(tab, 'reload');

      await browser.performCommand(window, tabReload.TRIGGER, {});

      expect(reloadSpy).toHaveBeenCalledTimes(1);
    });

    test('reload-tab: should handle non-existent tab gracefully', async () => {
      const window = browser.activeWindow!;

      await browser.performCommand(window, tabReload.TRIGGER, { tabId: 999 });

      expect(true).toBe(true);
    });

    test('go-back: should call clearFailLoad, cleanCertificateError, goBack in correct order', async () => {
      const { window, tab } = setupTab(browser);

      const clearFailLoadSpy = vi.spyOn(tab, 'clearFailLoad');
      const cleanCertSpy = vi.spyOn(tab, 'cleanCertificateError');
      const goBackSpy = vi.spyOn(tab, 'goBack');

      await browser.performCommand(window, tabHistoryBack.TRIGGER, { tabId: tab.id });

      expect(clearFailLoadSpy).toHaveBeenCalledTimes(1);
      expect(cleanCertSpy).toHaveBeenCalledTimes(1);
      expect(goBackSpy).toHaveBeenCalledTimes(1);

      expect(clearFailLoadSpy.mock.invocationCallOrder[0]).toBeLessThan(
        cleanCertSpy.mock.invocationCallOrder[0],
      );
      expect(cleanCertSpy.mock.invocationCallOrder[0]).toBeLessThan(
        goBackSpy.mock.invocationCallOrder[0],
      );
    });

    test('go-forward: should call clearFailLoad, cleanCertificateError, goForward in correct order', async () => {
      const { window, tab } = setupTab(browser);

      const clearFailLoadSpy = vi.spyOn(tab, 'clearFailLoad');
      const cleanCertSpy = vi.spyOn(tab, 'cleanCertificateError');
      const goForwardSpy = vi.spyOn(tab, 'goForward');

      await browser.performCommand(window, tabHistoryForward.TRIGGER, { tabId: tab.id });

      expect(clearFailLoadSpy).toHaveBeenCalledTimes(1);
      expect(cleanCertSpy).toHaveBeenCalledTimes(1);
      expect(goForwardSpy).toHaveBeenCalledTimes(1);

      expect(clearFailLoadSpy.mock.invocationCallOrder[0]).toBeLessThan(
        cleanCertSpy.mock.invocationCallOrder[0],
      );
      expect(cleanCertSpy.mock.invocationCallOrder[0]).toBeLessThan(
        goForwardSpy.mock.invocationCallOrder[0],
      );
    });

    test('go-to-history-entry: should clear the tab errors and go to the given index', async () => {
      const { window, tab } = setupTab(browser);

      const clearFailLoadSpy = vi.spyOn(tab, 'clearFailLoad');
      const cleanCertSpy = vi.spyOn(tab, 'cleanCertificateError');
      const goToSpy = vi.spyOn(tab, 'goToHistoryIndex').mockReturnValue(undefined);

      await browser.performCommand(window, tabHistoryGoTo.TRIGGER, { tabId: tab.id, index: 0 });

      expect(clearFailLoadSpy).toHaveBeenCalledTimes(1);
      expect(cleanCertSpy).toHaveBeenCalledTimes(1);
      expect(goToSpy).toHaveBeenCalledWith(0);
    });

    test('copy-url: should copy the tab URL to the clipboard and show it in the notification (issue #202)', async () => {
      const { window, tab } = setupTab(browser);

      const writeTextSpy = vi.spyOn(clipboard, 'writeText');
      const notificationSpy = vi.mocked(Notification);
      notificationSpy.mockClear();

      await browser.performCommand(window, urlCopy.TRIGGER, { tabId: tab.id });

      expect(writeTextSpy).toHaveBeenCalledTimes(1);
      expect(writeTextSpy).toHaveBeenCalledWith('https://example.com/');
      expect(notificationSpy).toHaveBeenCalledTimes(1);
      expect(notificationSpy).toHaveBeenCalledWith({
        title: 'URL Copied',
        body: 'https://example.com/',
      });
    });
  });

  describe('Open File Command (issue #596)', () => {
    test('tab-open-file: opens the selected file in a new selected tab using file://', async () => {
      const window = browser.activeWindow!;
      const dialogSpy = vi
        .spyOn(dialog, 'showOpenDialog')
        .mockResolvedValue({ canceled: false, filePaths: ['/tmp/My Docs/report.pdf'] });
      const openURLSpy = vi.spyOn(browser, 'openURL');

      await browser.performCommand(window, tabOpenFile.TRIGGER);

      expect(dialogSpy).toHaveBeenCalledTimes(1);
      expect(dialogSpy).toHaveBeenCalledWith(window.bw, { properties: ['openFile'] });
      expect(openURLSpy).toHaveBeenCalledTimes(1);
      expect(openURLSpy).toHaveBeenCalledWith('file:///tmp/My%20Docs/report.pdf', {
        selectTab: true,
      });
    });

    test('tab-open-file: keeps the exact selected path, including trailing spaces', async () => {
      const window = browser.activeWindow!;
      vi.spyOn(dialog, 'showOpenDialog').mockResolvedValue({
        canceled: false,
        filePaths: ['/tmp/report.html '],
      });
      const openURLSpy = vi.spyOn(browser, 'openURL');

      await browser.performCommand(window, tabOpenFile.TRIGGER);

      expect(openURLSpy).toHaveBeenCalledTimes(1);
      expect(openURLSpy).toHaveBeenCalledWith('file:///tmp/report.html%20', { selectTab: true });
    });

    test('tab-open-file: keeps the invoking tab profile when selection changes during the picker', async () => {
      const window = browser.activeWindow!;
      await browser.openURL('https://private.example.com', {
        partitionId: partitions.private.id,
        selectTab: true,
      });
      vi.spyOn(dialog, 'showOpenDialog').mockImplementation(async () => {
        await browser.openURL('https://default.example.com', {
          partitionId: partitions.default.id,
          selectTab: true,
        });
        return { canceled: false, filePaths: ['/tmp/report.html'] };
      });

      await browser.performCommand(window, tabOpenFile.TRIGGER);

      const opened = browser.tabs.find(({ tab }) => tab.url === 'file:///tmp/report.html');
      expect(opened).toBeDefined();
      expect(opened!.tab.partition.id).toBe(partitions.private.id);
    });

    test('tab-open-file: does nothing when the file picker is cancelled', async () => {
      const window = browser.activeWindow!;
      vi.spyOn(dialog, 'showOpenDialog').mockResolvedValue({ canceled: true, filePaths: [] });
      const openURLSpy = vi.spyOn(browser, 'openURL');
      const tabCountBefore = browser.tabs.length;

      await browser.performCommand(window, tabOpenFile.TRIGGER);

      expect(openURLSpy).not.toHaveBeenCalled();
      expect(browser.tabs.length).toBe(tabCountBefore);
    });

    test('tab-open-file: is listed as a visible command with a name and description', () => {
      const window = browser.activeWindow!;
      expect(tabOpenFile.Command.visible?.({ browser, window } as never)).toBe(true);
      expect(tabOpenFile.Command.name()).toBe('Open file');
      expect(tabOpenFile.Command.description()).toBe('Open a local file in a new tab.');
    });
  });

  describe('Command Visibility', () => {
    test('check-for-updates: should ask the browser updater to check', async () => {
      const window = browser.activeWindow!;
      const checkForUpdatesSpy = vi.spyOn(browser.appUpdater, 'checkForUpdates');

      await browser.performCommand(window, appCheckForUpdates.TRIGGER);

      expect(checkForUpdatesSpy).toHaveBeenCalledWith(true);
    });

    test('check-for-updates: should be visible when no update check is pending', () => {
      expect(
        appCheckForUpdates.Command.visible!({
          browser,
          window: null,
          desktop: null,
          tabContainer: null,
          tab: null,
        }),
      ).toBe(true);
    });

    test('check-for-updates: should be hidden while checking for updates', () => {
      vi.spyOn(browser.appUpdater, 'isChecking', 'get').mockReturnValue(true);

      expect(
        appCheckForUpdates.Command.visible!({
          browser,
          window: null,
          desktop: null,
          tabContainer: null,
          tab: null,
        }),
      ).toBe(false);
    });

    test('window-minimize: should be visible when window is not minimized', () => {
      const window = browser.activeWindow!;
      vi.spyOn(window.bw, 'isMinimized').mockReturnValue(false);

      const visibility = windowMinimize.Command.visible!({
        browser,
        window,
        desktop: window.selectedDesktop,
        tabContainer: window.selectedDesktop?.selectedTabContainer || null,
        tab: window.selectedDesktop?.selectedTabContainer?.selectedTab || null,
      });

      expect(visibility).toBe(true);
    });

    test('window-minimize: should be hidden when window is already minimized', () => {
      const window = browser.activeWindow!;
      vi.spyOn(window.bw, 'isMinimized').mockReturnValue(true);

      const visibility = windowMinimize.Command.visible!({
        browser,
        window,
        desktop: window.selectedDesktop,
        tabContainer: window.selectedDesktop?.selectedTabContainer || null,
        tab: window.selectedDesktop?.selectedTabContainer?.selectedTab || null,
      });

      expect(visibility).toBe(false);
    });

    test('tab-close: should be visible when tab exists', async () => {
      const window = browser.activeWindow!;
      const result = browser.openURL('https://example.com');

      // We need to check the actual tab
      expect(result).not.toBeNull();
      const desktop = window.selectedDesktop!;
      const tabContainer = desktop.tabContainers[0];
      const tab = tabContainer.tabs[0];

      // Select the tab to make it active
      await window.selectTab(tab.id);

      const visibility = tabClose.Command.visible!({
        browser,
        window,
        desktop,
        tabContainer: desktop.selectedTabContainer || null,
        tab: desktop.selectedTabContainer?.selectedTab || null,
      });

      expect(visibility).toBe(true);
    });

    test('tab-close: should be hidden when no tab exists', () => {
      const window = browser.activeWindow!;

      const visibility = tabClose.Command.visible!({
        browser,
        window,
        desktop: window.selectedDesktop,
        tabContainer: null,
        tab: null,
      });

      expect(visibility).toBe(false);
    });
  });

  describe('Command Metadata', () => {
    test('all commands should have required metadata', () => {
      const commands = [
        windowMinimize.Command,
        windowMaximize.Command,
        windowClose.Command,
        windowToggleSidebar.Command,
        windowToggleMaximizeArea.Command,
        desktopNext.Command,
        desktopPrev.Command,
        desktopSelect.Command,
        desktopRename.Command,
        desktopTheme.Command,
        tabNew.Command,
        tabNext.Command,
        tabPrev.Command,
        tabSuspend.Command,
        tabContainerSelectByIndex.Command,
        tabSelect.Command,
        tabClose.Command,
        tabReload.Command,
        tabHistoryBack.Command,
        tabHistoryForward.Command,
        tabHistoryGoTo.Command,
        urlEdit.Command,
        appCheckForUpdates.Command,
      ];

      commands.forEach((command) => {
        expect(command.trigger).toBeDefined();
        expect(typeof command.trigger).toBe('string');
        expect(command.name).toBeDefined();
        expect(typeof command.name).toBe('function');
        expect(typeof command.name()).toBe('string');
        expect(command.description).toBeDefined();
        expect(typeof command.description).toBe('function');
        expect(typeof command.description()).toBe('string');
        expect(command.handler).toBeDefined();
        expect(typeof command.handler).toBe('function');
      });
    });

    test('commands with modals should have correct modal configuration', () => {
      const commandsWithModals = [
        desktopSelect.Command,
        desktopRename.Command,
        desktopTheme.Command,
      ];

      commandsWithModals.forEach((command) => {
        expect(command.modal).toBeDefined();
        expect(command.modal?.page).toBeDefined();
        expect(typeof command.modal?.page).toBe('string');
      });
    });
  });
});
