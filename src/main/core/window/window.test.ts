import { expect, test, describe, vi, beforeEach } from 'vitest';
import type { TDesktopId } from '~/types';
import { MAX_SPLIT_TABS } from '~/constants';
import { Browser, getCommand, partitions, Window } from '@/core';
import { MIN_DESKTOPS, MAX_DESKTOPS } from './constants';

describe('Window', () => {
  let browser: Browser;
  let window: Window;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
  });

  test('recent created window should have MIN_DESKTOPS', () => {
    expect(window.desktops.length).toBe(MIN_DESKTOPS);

    for (let i = 0; i < MIN_DESKTOPS; i++) {
      expect(window.desktops[i].id).toBe(i + 1);
      expect(window.desktops[i].label).toBe(`${i + 1}: Unnamed`);
    }
  });

  test('go to next and previous desktop should work correctly', () => {
    expect(window.selectedDesktop.id).toBe(1);

    window.selectDesktop('prev');
    expect(window.selectedDesktop.id).toBe(5);

    window.selectDesktop('next');
    expect(window.selectedDesktop.id).toBe(1);

    window.selectDesktop(5);
    expect(window.selectedDesktop.id).toBe(5);

    window.selectDesktop('next');
    expect(window.selectedDesktop.id).toBe(1);
  });

  test('select tab should work correctly', () => {
    expect(window.selectedDesktop.id).toBe(1);
    const desktop = window.selectDesktop(3);
    expect(window.selectedDesktop.id).toBe(3);
    expect(desktop).not.toBeNull();
    expect(desktop?.selectedTabContainer).toBeNull();

    browser.openURL('http://example.com').then((result) => {
      expect(result).not.toBeNull();

      const { tab, window, tabContainer } = result!;

      window.selectTab(tab.id).then(() => {
        expect(desktop!.selectedTabContainer).not.toBeNull();
        expect(desktop!.selectedTabContainer?.id).toBe(tabContainer.id);
        expect(desktop!.selectedTabContainer!.selectedTab).not.toBeNull();
        expect(desktop!.selectedTabContainer!.selectedTab!.id).toBe(tab.id);
      });
    });
  });
});

describe('Window Tabs', () => {
  let browser: Browser;
  let window: Window;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
  });

  test('should return empty array when no tabs exist', () => {
    const allTabs = window.tabs;

    expect(allTabs).toEqual([]);
    expect(allTabs.length).toBe(0);
  });

  test('should return all tabs from a single desktop', async () => {
    // Open multiple tabs on desktop 1
    const result1 = await browser.openURL('http://example1.com');
    const result2 = await browser.openURL('http://example2.com');
    const result3 = await browser.openURL('http://example3.com');

    const allTabs = window.tabs;

    expect(allTabs.length).toBe(3);
    expect(allTabs[0].tab.id).toBe(result1!.tab.id);
    expect(allTabs[1].tab.id).toBe(result2!.tab.id);
    expect(allTabs[2].tab.id).toBe(result3!.tab.id);
  });

  test('should return all tabs from multiple desktops', async () => {
    // Open tabs on desktop 1 (default)
    const result1 = await browser.openURL('http://example1.com');

    // Switch to desktop 2 and open tabs
    window.selectDesktop(2);
    const result2 = await browser.openURL('http://example2.com');
    const result3 = await browser.openURL('http://example3.com');

    // Switch to desktop 3 and open a tab
    window.selectDesktop(3);
    const result4 = await browser.openURL('http://example4.com');

    const allTabs = window.tabs;

    expect(allTabs.length).toBe(4);

    // Verify each tab is present
    const tabIds = allTabs.map((t) => t.tab.id);
    expect(tabIds).toContain(result1!.tab.id);
    expect(tabIds).toContain(result2!.tab.id);
    expect(tabIds).toContain(result3!.tab.id);
    expect(tabIds).toContain(result4!.tab.id);
  });

  test('should return tabs with correct desktop and tabContainer references', async () => {
    const result = await browser.openURL('http://example.com');
    const allTabs = window.tabs;

    expect(allTabs.length).toBe(1);
    expect(allTabs[0].desktop.id).toBe(result!.desktop.id);
    expect(allTabs[0].tabContainer.id).toBe(result!.tabContainer.id);
    expect(allTabs[0].tab.id).toBe(result!.tab.id);
  });
});

describe('Window Suspend Tab', () => {
  let browser: Browser;
  let window: Window;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
  });

  test('should suspend a tab and return true', async () => {
    const result = await browser.openURL('http://example.com');
    expect(result).not.toBeNull();
    const { tab } = result!;

    // Select the tab first
    await window.selectTab(tab.id);
    expect(tab.suspended).toBe(false);

    const suspended = await window.suspendTab(tab.id);

    expect(suspended).toBe(true);
    expect(tab.suspended).toBe(true);
  });

  test('should return false when tab does not exist', async () => {
    const suspended = await window.suspendTab(999 as any);
    expect(suspended).toBe(false);
  });

  test('should deselect tab container when suspending selected tab', async () => {
    const result = await browser.openURL('http://example.com');
    expect(result).not.toBeNull();
    const { tab, desktop, tabContainer } = result!;

    // Select the tab
    await window.selectTab(tab.id);
    expect(desktop.selectedTabContainer?.id).toBe(tabContainer.id);
    expect(tabContainer.selectedTab?.id).toBe(tab.id);

    // Suspend the tab
    await window.suspendTab(tab.id);

    expect(tabContainer.selectedTab).toBeNull();
  });

  test('should deselect desktop tab container if suspended tab is selected', async () => {
    const result = await browser.openURL('http://example.com');
    expect(result).not.toBeNull();
    const { tab, desktop, tabContainer } = result!;

    // Select the tab
    await window.selectTab(tab.id);
    expect(desktop.selectedTabContainer?.id).toBe(tabContainer.id);

    // Suspend the tab
    await window.suspendTab(tab.id);

    expect(desktop.selectedTabContainer).toBeNull();
  });

  test('should emit window:tab-did-suspend event', async () => {
    const result = await browser.openURL('http://example.com');
    const { tab } = result!;

    await window.selectTab(tab.id);

    const eventSpy = vi.fn();
    window.eventsChannel.on('window:tab-did-suspend', eventSpy);

    await window.suspendTab(tab.id);

    expect(eventSpy).toHaveBeenCalledWith(window);
  });

  test('should suspend all tabs in the tab container', async () => {
    // Open first tab which creates a tab container
    const result1 = await browser.openURL('http://example1.com');
    expect(result1).not.toBeNull();

    const { tab: tab1 } = result1!;

    // Manually activate tab1
    tab1.activate();
    expect(tab1.suspended).toBe(false);

    // Suspend the tab
    const result = await window.suspendTab(tab1.id);
    expect(result).toBe(true);

    // Tab should be suspended
    expect(tab1.suspended).toBe(true);

    // Verify the tab container was deselected
    expect(window.selectedDesktop.selectedTabContainer).toBeNull();
  });
});

describe('Window Last Accessed Tab', () => {
  let browser: Browser;
  let window: Window;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
  });

  test('should return null when no tabs exist', () => {
    const lastTab = window.getLastAccessedTab();
    expect(lastTab).toBeNull();
  });

  test('should return the most recently accessed tab', async () => {
    const result1 = await browser.openURL('http://example1.com');
    const result2 = await browser.openURL('http://example2.com');
    const result3 = await browser.openURL('http://example3.com');

    expect(result1).not.toBeNull();
    expect(result2).not.toBeNull();
    expect(result3).not.toBeNull();

    // Select tabs in a specific order to set lastAccessed timestamps
    await window.selectTab(result1!.tab.id);
    await new Promise((resolve) => setTimeout(resolve, 10)); // Small delay to ensure different timestamps

    await window.selectTab(result2!.tab.id);
    await new Promise((resolve) => setTimeout(resolve, 10));

    await window.selectTab(result3!.tab.id);
    await new Promise((resolve) => setTimeout(resolve, 10));

    const lastTab = window.getLastAccessedTab();

    expect(lastTab).not.toBeNull();
    expect(lastTab!.tab.id).toBe(result3!.tab.id);
  });

  test('should exclude suspended tabs', async () => {
    const result1 = await browser.openURL('http://example1.com');
    const result2 = await browser.openURL('http://example2.com');

    expect(result1).not.toBeNull();
    expect(result2).not.toBeNull();

    // Verify they are in different containers
    expect(result1!.tabContainer.id).not.toBe(result2!.tabContainer.id);

    // Manually activate both tabs
    result1!.tab.activate();
    result2!.tab.activate();

    // Verify both are not suspended
    expect(result1!.tab.suspended).toBe(false);
    expect(result2!.tab.suspended).toBe(false);

    // Update last accessed times with a delay
    result1!.tab.updateLastAccessed();
    await new Promise((resolve) => setTimeout(resolve, 10));
    result2!.tab.updateLastAccessed();
    await new Promise((resolve) => setTimeout(resolve, 10));

    // Manually suspend result2 to test filtering
    result2!.tab.suspend();
    expect(result2!.tab.suspended).toBe(true);

    // Result1 should still not be suspended
    expect(result1!.tab.suspended).toBe(false);

    const lastTab = window.getLastAccessedTab();

    expect(lastTab).not.toBeNull();
    expect(lastTab!.tab.id).toBe(result1!.tab.id);
  });

  test('should filter by desktop when provided', async () => {
    const desktop1 = window.getDesktop(1)!;
    const desktop2 = window.getDesktop(2)!;

    // Open tab on desktop 1
    const result1 = await browser.openURL('http://example1.com');

    // Switch to desktop 2 and open tab
    window.selectDesktop(2);
    const result2 = await browser.openURL('http://example2.com');

    // Manually activate both tabs
    result1!.tab.activate();
    result2!.tab.activate();

    // Update last accessed with delays
    result1!.tab.updateLastAccessed();
    await new Promise((resolve) => setTimeout(resolve, 10));
    result2!.tab.updateLastAccessed();
    await new Promise((resolve) => setTimeout(resolve, 10));

    // Get last accessed tab for desktop 1
    const lastTabDesktop1 = window.getLastAccessedTab({ desktop: desktop1 });
    expect(lastTabDesktop1).not.toBeNull();
    expect(lastTabDesktop1!.tab.id).toBe(result1!.tab.id);
    expect(lastTabDesktop1!.desktop.id).toBe(1);

    // Get last accessed tab for desktop 2
    const lastTabDesktop2 = window.getLastAccessedTab({ desktop: desktop2 });
    expect(lastTabDesktop2).not.toBeNull();
    expect(lastTabDesktop2!.tab.id).toBe(result2!.tab.id);
    expect(lastTabDesktop2!.desktop.id).toBe(2);
  });

  test('should return null when all tabs are suspended', async () => {
    const result1 = await browser.openURL('http://example1.com');
    const result2 = await browser.openURL('http://example2.com');

    await window.selectTab(result1!.tab.id);
    await window.selectTab(result2!.tab.id);

    // Suspend all tabs
    await window.suspendTab(result1!.tab.id);
    await window.suspendTab(result2!.tab.id);

    const lastTab = window.getLastAccessedTab();

    expect(lastTab).toBeNull();
  });

  test('should return null when filtering by desktop with no non-suspended tabs', async () => {
    const result = await browser.openURL('http://example.com');
    await window.selectTab(result!.tab.id);

    const desktop = window.getDesktop(1)!;

    // Suspend the tab
    await window.suspendTab(result!.tab.id);

    const lastTab = window.getLastAccessedTab({ desktop });

    expect(lastTab).toBeNull();
  });
});

describe('Window Selecdt Tab', () => {
  let browser: Browser;
  let window: Window;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
  });

  test('should hide the tooltip when resuming a suspended tab', async () => {
    const result = await browser.openURL('http://example.com');
    const { tab } = result!;
    await window.selectTab(tab.id);
    await window.suspendTab(tab.id);
    expect(tab.suspended).toBe(true);

    window.showTooltip('tooltip', 10, 10);
    expect(window.getView('tooltip')).not.toBeNull();

    await window.selectTab(tab.id);

    expect(tab.suspended).toBe(false);
    expect(window.getView('tooltip')).toBeNull();
  });

  test('should keep the tooltip when selecting an active tab', async () => {
    const result = await browser.openURL('http://example.com');
    const { tab } = result!;
    await window.selectTab(tab.id);

    window.showTooltip('tooltip', 10, 10);
    await window.selectTab(tab.id);

    expect(window.getView('tooltip')).not.toBeNull();
  });

  test('should select a tab by id', async () => {
    const result = await browser.openURL('http://example.com');
    expect(result).not.toBeNull();
    const { tab, tabContainer, desktop } = result!;

    await window.selectTab(tab.id);

    expect(desktop.selectedTabContainer?.id).toBe(tabContainer.id);
    expect(tabContainer.selectedTab?.id).toBe(tab.id);
  });

  test('should select next tab when target is "next"', async () => {
    const result1 = await browser.openURL('http://example1.com');
    const result2 = await browser.openURL('http://example2.com');
    const result3 = await browser.openURL('http://example3.com');

    // Select first tab
    await window.selectTab(result1!.tab.id);
    expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(result1!.tab.id);

    // Select next tab
    await window.selectTab('next');
    expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(result2!.tab.id);

    // Select next tab again
    await window.selectTab('next');
    expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(result3!.tab.id);
  });

  test('should wrap around when selecting next tab at the end', async () => {
    const result1 = await browser.openURL('http://example1.com');
    const result2 = await browser.openURL('http://example2.com');

    // Select last tab
    await window.selectTab(result2!.tab.id);
    expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(result2!.tab.id);

    // Select next should wrap to first
    await window.selectTab('next');
    expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(result1!.tab.id);
  });

  test('should select previous tab when target is "prev"', async () => {
    const result1 = await browser.openURL('http://example1.com');
    const result2 = await browser.openURL('http://example2.com');
    const result3 = await browser.openURL('http://example3.com');

    // Select third tab
    await window.selectTab(result3!.tab.id);
    expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(result3!.tab.id);

    // Select previous tab
    await window.selectTab('prev');
    expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(result2!.tab.id);

    // Select previous tab again
    await window.selectTab('prev');
    expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(result1!.tab.id);
  });

  test('should wrap around when selecting previous tab at the start', async () => {
    const result1 = await browser.openURL('http://example1.com');
    const result2 = await browser.openURL('http://example2.com');

    // Select first tab
    await window.selectTab(result1!.tab.id);
    expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(result1!.tab.id);

    // Select previous should wrap to last
    await window.selectTab('prev');
    expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(result2!.tab.id);
  });

  describe('selectTab next/prev with parent/child hierarchy', () => {
    test('next from a parent enters the first child when one exists', async () => {
      const p1 = await browser.openURL('http://p1.com', { selectTab: true });
      const p2 = await browser.openURL('http://p2.com', { selectTab: true });
      const c1 = await browser.openURL('http://c1.com', {
        parentTabContainer: p2!.tabContainer,
        selectTab: true,
      });

      // Currently c1 is selected. Going prev should reach p2.
      await window.selectTab('prev');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(p2!.tab.id);

      // Going prev from p2 should reach p1.
      await window.selectTab('prev');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(p1!.tab.id);

      // From p1 going next should go to p2 (parent tabs first, then children).
      await window.selectTab('next');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(p2!.tab.id);

      // From p2 going next should go to c1.
      await window.selectTab('next');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(c1!.tab.id);
    });

    test('next traverses multiple children in DFS pre-order with wrap-around', async () => {
      const parent = await browser.openURL('http://parent.com', { selectTab: true });
      const c1 = await browser.openURL('http://c1.com', {
        parentTabContainer: parent!.tabContainer,
        selectTab: true,
      });
      const c2 = await browser.openURL('http://c2.com', {
        parentTabContainer: parent!.tabContainer,
        selectTab: true,
      });
      // c2 is currently selected. Sequence: [parent.tab, c1.tab, c2.tab].

      // prev → c1.
      await window.selectTab('prev');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(c1!.tab.id);

      // prev → parent.
      await window.selectTab('prev');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(parent!.tab.id);

      // next → c1.
      await window.selectTab('next');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(c1!.tab.id);

      // next → c2.
      await window.selectTab('next');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(c2!.tab.id);

      // next from c2 wraps around to parent.
      await window.selectTab('next');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(parent!.tab.id);
    });

    test('next from the last child jumps to the next parent', async () => {
      const p1 = await browser.openURL('http://p1.com', { selectTab: true });
      const lastChildTab = await browser.openURL('http://lastChild.com', {
        parentTabContainer: p1!.tabContainer,
        selectTab: true,
      });
      const p2 = await browser.openURL('http://p2.com', { selectTab: true });

      // From p2 (selected), prev → wraps to last visible tab: lastChildTab.
      await window.selectTab('prev');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(
        lastChildTab!.tab.id,
      );

      // From lastChildTab, next → p2.
      await window.selectTab('next');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(p2!.tab.id);
    });

    test('prev from first tab of a child moves to the parent last tab', async () => {
      const parent = await browser.openURL('http://parent.com', { selectTab: true });
      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
        selectTab: true,
      });

      // Currently child selected. prev → parent.
      await window.selectTab('prev');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(parent!.tab.id);
      expect(child!.tab.isClosed).toBe(false);
    });

    test('closed tabs inside children are skipped during navigation', async () => {
      const parent = await browser.openURL('http://parent.com', { selectTab: true });
      const closedChildTab = await browser.openURL('http://closedChild.com', {
        parentTabContainer: parent!.tabContainer,
        selectTab: true,
      });
      const openChildTab = await browser.openURL('http://openChild.com', {
        parentTabContainer: parent!.tabContainer,
        selectTab: true,
      });
      await browser.closeTab(closedChildTab!.tab.id);

      // closeTab of a soft-closed container sets desktop.selectedTabContainer
      // to null as a side effect (pre-existing behavior, not in scope here).
      // Re-select openChildTab to continue the navigation test.
      window.selectedDesktop!.selectTabContainer(openChildTab!.tabContainer.id);
      openChildTab!.tabContainer.selectTab(openChildTab!.tab.id);

      // openChildTab is currently selected. With closedChildTab filtered out
      // the visible sequence is [parent.tab, openChildTab.tab].
      expect(closedChildTab!.tab.isClosed).toBe(true);
      expect(openChildTab!.tab.isClosed).toBe(false);

      // prev → parent (closedChildTab is skipped).
      await window.selectTab('prev');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(parent!.tab.id);

      // next skips closedChildTab and lands on openChildTab.
      await window.selectTab('next');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(
        openChildTab!.tab.id,
      );
    });

    test('navigation wraps around the full desktop (parent + child + parent)', async () => {
      const p1 = await browser.openURL('http://p1.com', { selectTab: true });
      const lastChildTab = await browser.openURL('http://lastChild.com', {
        parentTabContainer: p1!.tabContainer,
        selectTab: true,
      });
      const p2 = await browser.openURL('http://p2.com', { selectTab: true });
      // p2 is currently selected. Sequence: [p1.tab, lastChildTab.tab, p2.tab].

      // prev from p2 (index 2) → lastChildTab (index 1).
      await window.selectTab('prev');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(
        lastChildTab!.tab.id,
      );

      // prev from lastChildTab (index 1) → p1 (index 0).
      await window.selectTab('prev');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(p1!.tab.id);

      // next → lastChildTab.
      await window.selectTab('next');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(
        lastChildTab!.tab.id,
      );

      // next → p2.
      await window.selectTab('next');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(p2!.tab.id);

      // next from p2 (last) wraps around to p1 (first).
      await window.selectTab('next');
      expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(p1!.tab.id);
    });
  });

  test('should switch desktops when selecting a tab from different desktop', async () => {
    // Open tab on desktop 1
    const result1 = await browser.openURL('http://example1.com');

    // Switch to desktop 2 and open tab
    window.selectDesktop(2);
    browser.openURL('http://example2.com');

    expect(window.selectedDesktop.id).toBe(2);

    // Select tab from desktop 1
    await window.selectTab(result1!.tab.id);

    expect(window.selectedDesktop.id).toBe(1);
    expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(result1!.tab.id);
  });

  test('should resume suspended tab when selected', async () => {
    const result = await browser.openURL('http://example.com');
    const { tab } = result!;

    // Select and then suspend the tab
    await window.selectTab(tab.id);
    await window.suspendTab(tab.id);
    expect(tab.suspended).toBe(true);

    // Select the suspended tab
    await window.selectTab(tab.id);

    expect(tab.suspended).toBe(false);
  });

  test('should update lastAccessed timestamp when selecting tab', async () => {
    const result = await browser.openURL('http://example.com');
    const { tab } = result!;

    const initialLastAccessed = tab.lastAccessed;
    await new Promise((resolve) => setTimeout(resolve, 10));

    await window.selectTab(tab.id);

    expect(tab.lastAccessed).toBeGreaterThan(initialLastAccessed);
  });

  test('should update lastAccessed for the selected tab of the target desktop', async () => {
    const firstResult = await browser.openURL('http://first.example.com');
    await window.selectTab(firstResult!.tab.id);
    window.selectDesktop(2);
    const secondResult = await browser.openURL('http://second.example.com');
    await window.selectTab(secondResult!.tab.id);

    const firstTabUpdateSpy = vi.spyOn(firstResult!.tab, 'updateLastAccessed');
    const secondTabUpdateSpy = vi.spyOn(secondResult!.tab, 'updateLastAccessed');

    window.selectDesktop(1);

    expect(firstTabUpdateSpy).toHaveBeenCalledTimes(1);
    expect(secondTabUpdateSpy).not.toHaveBeenCalled();
  });

  test('should emit window:selected-tab-did-change event', async () => {
    const result = await browser.openURL('http://example.com');
    const { tab } = result!;

    const eventSpy = vi.fn();
    window.eventsChannel.on('window:selected-tab-did-change', eventSpy);

    await window.selectTab(tab.id);

    expect(eventSpy).toHaveBeenCalledWith(window, expect.objectContaining({ tab }));
  });

  test('should do nothing when selecting non-existent tab', async () => {
    const result = await browser.openURL('http://example.com');
    await window.selectTab(result!.tab.id);

    const initialSelectedDesktop = window.selectedDesktop.id;

    // Try to select non-existent tab
    await window.selectTab(999 as any);

    // Should remain unchanged
    expect(window.selectedDesktop.id).toBe(initialSelectedDesktop);
  });

  test('should handle selecting next/prev when no tab container is selected', async () => {
    const result = await browser.openURL('http://example.com', { selectTab: true });

    // Select any tab initially
    expect(window.selectedDesktop.selectedTabContainer).not.toBeNull();

    // Select next should select first tab
    await window.selectTab('next');

    expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(result!.tab.id);
  });
});

describe('Window Close Tab', () => {
  let browser: Browser;
  let window: Window;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
  });

  test('should close a tab and return true', async () => {
    const result = await browser.openURL('http://example.com');
    expect(result).not.toBeNull();
    const { tab, tabContainer } = result!;

    expect(tabContainer.tabs.length).toBe(1);

    const closed = await browser.closeTab(tab.id);

    expect(closed).toBe(true);
    expect(tabContainer.tabs.length).toBe(1);
  });

  test('should return false when tab does not exist', async () => {
    const closed = await browser.closeTab(999 as any);
    expect(closed).toBe(false);
  });

  test('should emit window:tab-did-close event', async () => {
    const result = await browser.openURL('http://example.com');
    const { tab } = result!;

    const eventSpy = vi.fn();
    window.eventsChannel.on('window:tab-did-close', eventSpy);

    await browser.closeTab(tab.id);

    expect(eventSpy).toHaveBeenCalledWith(window);
  });

  test("shouldn't close tab container if all tabs are mark as closed", async () => {
    const result = await browser.openURL('http://example.com');
    expect(result).not.toBeNull();
    const { tab, tabContainer, desktop } = result!;

    expect(desktop.tabContainers.length).toBe(1);
    expect(desktop.tabContainers[0].id).toBe(tabContainer.id);

    await browser.closeTab(tab.id);

    expect(desktop.tabContainers.length).toBe(1);
  });

  test('should deselect tab container when closed tab container was selected', async () => {
    const result = await browser.openURL('http://example.com');
    expect(result).not.toBeNull();
    const { tab, desktop, tabContainer } = result!;

    // Select the tab
    await window.selectTab(tab.id);
    expect(desktop.selectedTabContainer?.id).toBe(tabContainer.id);

    // Close the tab
    await browser.closeTab(tab.id);

    expect(desktop.selectedTabContainer).toBeNull();
  });

  test('should not close tab container when it has remaining tabs', async () => {
    const result1 = await browser.openURL('http://example.com', {
      selectTab: true,
    });
    const { tab: tab1, tabContainer, desktop } = result1!;

    const result2 = await browser.openURL('http://example.com', { targetId: 'split-tab' });
    const { tab: tab2 } = result2!;

    expect(tabContainer.tabs.length).toBe(2);
    expect(desktop.tabContainers.length).toBe(1);

    // Close the first tab
    await browser.closeTab(tab1.id);

    // Tab container should still exist with one tab
    expect(tabContainer.tabs.length).toBe(2);
    expect(desktop.tabContainers.length).toBe(1);

    expect(tabContainer.getTab(tab1.id)).toBe(tab1);
    expect(tabContainer.getTab(tab1.id)?.isClosed).toBeTruthy();
    expect(tabContainer.getTab(tab2.id)).toBe(tab2);
    expect(tabContainer.getTab(tab2.id)?.isClosed).toBeFalsy();
  });

  test('should handle closing tab from different desktop', async () => {
    const desktop1 = window.getDesktop(1)!;

    // Open tab on desktop 1
    const result1 = await browser.openURL('http://example1.com');
    expect(result1).not.toBeNull();
    expect(result1!.desktop.id).toBe(1);

    // Switch to desktop 2 and open tab
    window.selectDesktop(2);
    const result2 = await browser.openURL('http://example2.com');
    expect(result2).not.toBeNull();
    expect(result2!.desktop.id).toBe(2);

    expect(window.selectedDesktop.id).toBe(2);

    // Verify result1 tab exists on desktop 1
    const tabBeforeClose = desktop1.getTab(result1!.tab.id);
    expect(tabBeforeClose).not.toBeNull();

    // Close tab from desktop 1 while on desktop 2
    const closed = await browser.closeTab(result1!.tab.id);

    expect(closed).toBe(true);
    expect(window.selectedDesktop.id).toBe(2); // Should remain on desktop 2

    // Verify tab is removed from desktop 1
    const tabAfterClose = desktop1.getTab(result1!.tab.id);
    expect(tabAfterClose).not.toBeNull();
    expect(tabAfterClose!.tab.isClosed).toBeTruthy();

    // Verify result2 tab still exists
    expect(window.getTab(result2!.tab.id)).not.toBeNull();
  });

  test('should handle closing multiple tabs sequentially', async () => {
    const result1 = await browser.openURL('http://example1.com');
    const result2 = await browser.openURL('http://example2.com');
    const result3 = await browser.openURL('http://example3.com');

    expect(window.tabs.length).toBe(3);

    for (const tabInfo of window.tabs) {
      expect(tabInfo.tab.isClosed).toBeFalsy();
    }

    await browser.closeTab(result1!.tab.id);
    expect(window.tabs.length).toBe(3);

    await browser.closeTab(result2!.tab.id);
    expect(window.tabs.length).toBe(3);

    await browser.closeTab(result3!.tab.id);
    expect(window.tabs.length).toBe(3);

    for (const tabInfo of window.tabs) {
      expect(tabInfo.tab.isClosed).toBeTruthy();
    }
  });

  test('should handle closing currently selected tab', async () => {
    const result = await browser.openURL('http://example.com');
    expect(result).not.toBeNull();
    const { tab, tabContainer, desktop } = result!;

    // Select the tab
    await window.selectTab(tab.id);
    expect(desktop.selectedTabContainer?.selectedTab?.id).toBe(tab.id);

    // Close the selected tab
    await browser.closeTab(tab.id);

    // Tab should be gone
    expect(tabContainer.selectedTab).toBeNull();
    expect(desktop.selectedTabContainer).toBeNull();
  });

  test('should refresh visible tab view after closing tab', async () => {
    const result1 = await browser.openURL('http://example1.com');
    await browser.openURL('http://example2.com');

    // Select first tab
    await window.selectTab(result1!.tab.id);

    const refreshSpy = vi.spyOn(window, 'renderViews');

    // Close the tab
    await browser.closeTab(result1!.tab.id);

    expect(refreshSpy).toHaveBeenCalled();

    refreshSpy.mockRestore();
  });

  test('should handle closing tab when container has no selected tab', async () => {
    const result = await browser.openURL('http://example.com');
    expect(result).not.toBeNull();
    const { tab, tabContainer } = result!;

    // Manually deselect the tab in the container
    tabContainer.selectTab(null);
    expect(tabContainer.selectedTab).toBeNull();

    // Close the tab
    const closed = await browser.closeTab(tab.id);

    expect(closed).toBe(true);
    expect(tabContainer.tabs.length).toBe(1);
    expect(tabContainer.tabs[0].isClosed).toBe(true);
  });

  test('Multiple closed tabs persist in the interface even when they have been set with a closed status', async () => {
    // Open tabs on multiple desktops
    const result1 = await browser.openURL('http://example1.com');
    window.selectDesktop(2);
    const result2 = await browser.openURL('http://example2.com');
    window.selectDesktop(3);
    const result3 = await browser.openURL('http://example3.com');

    expect(window.tabs.length).toBe(3);

    // Close all tabs
    await browser.closeTab(result1!.tab.id);
    await browser.closeTab(result2!.tab.id);
    await browser.closeTab(result3!.tab.id);

    expect(window.tabs.length).toBe(3);

    for (const tabInfo of window.tabs) {
      expect(tabInfo.tab.isClosed).toBe(true);
    }

    expect(window.getDesktop(1)!.tabContainers.length).toBe(1);
    expect(window.getDesktop(2)!.tabContainers.length).toBe(1);
    expect(window.getDesktop(3)!.tabContainers.length).toBe(1);
  });

  test('Close private tabs should remove completly the tab from the interface', async () => {
    const result1 = await browser.openURL('http://example.com', {
      partitionId: partitions.private.id,
      selectTab: true,
    });

    const { window, desktop, tabContainer } = result1!;

    expect(window.selectedTab).not.toBeNull();

    const result2 = await browser.openURL('http://example.com', {
      partitionId: partitions.private.id,
      targetId: 'split-tab',
    });

    expect(desktop.tabContainers.length).toBe(1);
    expect(tabContainer.tabs.length).toBe(2);

    // Close the first tab
    await browser.closeTab(result1!.tab.id);

    expect(desktop.tabContainers.length).toBe(1);
    expect(tabContainer.tabs.length).toBe(1);

    // Close the second tab
    await browser.closeTab(result2!.tab.id);
    expect(desktop.tabContainers.length).toBe(0);
  });
});

describe('Window Move Desktop', () => {
  let browser: Browser;
  let window: Window;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
  });

  test('move desktop left should swap desktops in the map', () => {
    const origDesktop1 = window.getDesktop(1)!;
    const origDesktop2 = window.getDesktop(2)!;

    window.moveDesktop(2, 'left');

    expect(window.getDesktop(1)).toBe(origDesktop2);
    expect(window.getDesktop(1)!.id).toBe(1);

    expect(window.getDesktop(2)).toBe(origDesktop1);
    expect(window.getDesktop(2)!.id).toBe(2);
  });

  test('move desktop right should swap desktops in the map', () => {
    const origDesktop1 = window.getDesktop(1)!;
    const origDesktop2 = window.getDesktop(2)!;

    window.moveDesktop(1, 'right');

    expect(window.getDesktop(1)).toBe(origDesktop2);
    expect(window.getDesktop(1)!.id).toBe(1);

    expect(window.getDesktop(2)).toBe(origDesktop1);
    expect(window.getDesktop(2)!.id).toBe(2);
  });

  test('move left at first position does nothing', () => {
    expect(window.getDesktop(1)!.id).toBe(1);

    window.moveDesktop(1, 'left');

    expect(window.getDesktop(1)!.id).toBe(1);
    expect(window.desktops.length).toBe(MIN_DESKTOPS);
  });

  test('move right at last position does nothing', () => {
    expect(window.getDesktop(MIN_DESKTOPS)!.id).toBe(MIN_DESKTOPS);

    window.moveDesktop(MIN_DESKTOPS, 'right');

    expect(window.getDesktop(MIN_DESKTOPS)!.id).toBe(MIN_DESKTOPS);
    expect(window.desktops.length).toBe(MIN_DESKTOPS);
  });

  test('iteration order stays sequential by id after moving right', () => {
    const origD3 = window.getDesktop(3)!;
    const origD4 = window.getDesktop(4)!;

    window.moveDesktop(3, 'right');

    expect(window.desktops.map((d) => d.id)).toEqual([1, 2, 3, 4, 5]);
    expect(window.getDesktop(3)).toBe(origD4);
    expect(window.getDesktop(4)).toBe(origD3);
  });

  test('iteration order stays sequential by id after moving left', () => {
    const origD1 = window.getDesktop(1)!;
    const origD2 = window.getDesktop(2)!;

    window.moveDesktop(2, 'left');

    expect(window.desktops.map((d) => d.id)).toEqual([1, 2, 3, 4, 5]);
    expect(window.getDesktop(1)).toBe(origD2);
    expect(window.getDesktop(2)).toBe(origD1);
  });

  test('selected desktop follows the move', () => {
    window.selectDesktop(2);
    expect(window.selectedDesktop.id).toBe(2);

    window.moveDesktop(2, 'left');

    expect(window.selectedDesktop.id).toBe(1);
  });

  test('label updates after move', () => {
    const d1 = window.getDesktop(1)!;
    const d2 = window.getDesktop(2)!;

    d1.setName('Wrk', 'Work');
    d2.setName('Pers', 'Personal');

    window.moveDesktop(2, 'left');

    // d1 was at position 1, now at position 2 (id=2, name=Work)
    expect(d1.label).toBe('2: Work');
    // d2 was at position 2, now at position 1 (id=1, name=Personal)
    expect(d2.label).toBe('1: Personal');
  });

  test('move desktop emits desktops-order-did-change event', () => {
    const eventSpy = vi.fn();
    window.eventsChannel.on('window:desktops-order-did-change', eventSpy);

    window.moveDesktop(2, 'left');

    expect(eventSpy).toHaveBeenCalledWith(window);
  });

  test('tabs follow desktop when moving left', async () => {
    window.selectDesktop(2);
    const result = await browser.openURL('http://example.com');

    expect(window.getDesktop(1)!.tabs.length).toBe(0);
    expect(window.getDesktop(2)!.tabs.length).toBe(1);

    window.moveDesktop(2, 'left');

    expect(window.getDesktop(1)!.tabs.length).toBe(1);
    expect(window.getDesktop(1)!.getTab(result!.tab.id)).not.toBeNull();

    expect(window.getDesktop(2)!.tabs.length).toBe(0);
  });

  test('tabs follow desktop when moving right', async () => {
    window.selectDesktop(1);
    const result = await browser.openURL('http://example.com');

    expect(window.getDesktop(1)!.tabs.length).toBe(1);
    expect(window.getDesktop(2)!.tabs.length).toBe(0);

    window.moveDesktop(1, 'right');

    expect(window.getDesktop(2)!.tabs.length).toBe(1);
    expect(window.getDesktop(2)!.getTab(result!.tab.id)).not.toBeNull();

    expect(window.getDesktop(1)!.tabs.length).toBe(0);
  });

  test('tab desktop property reflects moved id', async () => {
    window.selectDesktop(2);
    const result = await browser.openURL('http://example.com');

    expect(result!.desktop.id).toBe(2);

    window.moveDesktop(2, 'left');

    // Same desktop object, now at position 1 with id=1
    expect(result!.desktop.id).toBe(1);
  });
});

describe('Window Close Desktop', () => {
  let browser: Browser;
  let window: Window;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
  });

  test('close desktop removes and renumbers', () => {
    window.createDesktop(6);
    window.createDesktop(7);

    window.closeDesktop(3);

    expect(window.desktops.map((d) => d.id)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  test('close desktop returns false at MIN_DESKTOPS', () => {
    expect(window.closeDesktop(3)).toBe(false);
    expect(window.desktops.length).toBe(MIN_DESKTOPS);
  });

  test('close desktop returns false for non-existent id', () => {
    expect(window.closeDesktop(99 as TDesktopId)).toBe(false);
  });

  test('close desktop returns false when desktop has tabs', async () => {
    window.selectDesktop(3);
    await browser.openURL('http://example.com');

    expect(window.closeDesktop(3)).toBe(false);
  });

  test('close desktop selects next when current deleted', () => {
    window.createDesktop(6);
    window.createDesktop(7);

    window.selectDesktop(3);
    window.closeDesktop(3);

    expect(window.selectedDesktop.id).toBe(3);
  });

  test('close last desktop selects previous', () => {
    window.createDesktop(6);
    window.selectDesktop(6);
    window.closeDesktop(6);

    expect(window.selectedDesktop.id).toBe(5);
  });

  test('close first desktop selects next', () => {
    window.createDesktop(6);
    window.selectDesktop(1);
    window.closeDesktop(1);

    expect(window.selectedDesktop.id).toBe(1);
  });

  test('close desktop renumbers preserving names', () => {
    window.createDesktop(6);
    window.createDesktop(7);

    window.getDesktop(5)!.setName('Fve', 'Five');

    window.closeDesktop(3);

    const d = window.getDesktop(4)!;
    expect(d.shortName).toBe('Fve');
    expect(d.longName).toBe('Five');
    expect(d.id).toBe(4);
  });

  test('close desktop emits desktop-did-remove event', () => {
    window.createDesktop(6);

    const eventSpy = vi.fn();
    window.eventsChannel.on('window:desktop-did-remove', eventSpy);

    window.closeDesktop(3);

    expect(eventSpy).toHaveBeenCalledWith(window);
  });

  describe('MAX_DESKTOPS', () => {
    test('createDesktop succeeds up to MAX_DESKTOPS', () => {
      for (let i = MIN_DESKTOPS + 1; i <= MAX_DESKTOPS; i++) {
        const desktop = window.createDesktop(i);
        expect(desktop).not.toBeNull();
        expect(desktop!.id).toBe(i);
      }
      expect(window.desktops.length).toBe(MAX_DESKTOPS);
    });

    test('createDesktop returns null beyond MAX_DESKTOPS', () => {
      for (let i = MIN_DESKTOPS + 1; i <= MAX_DESKTOPS; i++) {
        window.createDesktop(i);
      }

      const result = window.createDesktop(MAX_DESKTOPS + 1);
      expect(result).toBeNull();
      expect(window.desktops.length).toBe(MAX_DESKTOPS);
    });

    test('add-desktop command visibility is false at max desktops', () => {
      const command = getCommand('add-desktop');
      expect(command).not.toBeNull();
      expect(command!.visible).toBeDefined();

      const visibilityArgs = { browser, window, desktop: null, tabContainer: null, tab: null };

      expect(command!.visible!(visibilityArgs)).toBe(true);

      for (let i = MIN_DESKTOPS + 1; i <= MAX_DESKTOPS; i++) {
        window.createDesktop(i);
      }

      expect(command!.visible!(visibilityArgs)).toBe(false);
    });
  });
});

describe('Window Open Closed Tab', () => {
  let browser: Browser;
  let window: Window;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
  });

  test('should reopen a closed tab and mark it as not closed', async () => {
    const result = await browser.openURL('http://example.com');
    const { tab } = result!;
    await window.selectTab(tab.id);

    await browser.closeTab(tab.id);
    expect(tab.isClosed).toBe(true);

    window.openClosedTab(tab.id);

    expect(tab.isClosed).toBe(false);
  });

  test('should hide the tooltip when reopening a closed tab', async () => {
    const result = await browser.openURL('http://example.com');
    const { tab } = result!;
    await window.selectTab(tab.id);

    await browser.closeTab(tab.id);
    window.showTooltip('tooltip', 10, 10);
    window.openClosedTab(tab.id);

    expect(window.getView('tooltip')).toBeNull();
  });

  test('should resume a closed tab (suspended = false)', async () => {
    const result = await browser.openURL('http://example.com');
    const { tab } = result!;
    await window.selectTab(tab.id);

    await browser.closeTab(tab.id);
    window.openClosedTab(tab.id);

    expect(tab.suspended).toBe(false);
  });

  test('should add the view back to the window after reopen', async () => {
    const result = await browser.openURL('http://example.com');
    const { tab } = result!;
    await window.selectTab(tab.id);

    await browser.closeTab(tab.id);

    const viewsAfterClose = window.views.filter((v) => v.viewId.startsWith(`tab-${tab.id}#`));
    expect(viewsAfterClose.length).toBe(0);

    window.openClosedTab(tab.id);

    const viewsAfterReopen = window.views.filter((v) => v.viewId.startsWith(`tab-${tab.id}#`));
    expect(viewsAfterReopen.length).toBeGreaterThan(0);
  });

  test('should select the reopened tab', async () => {
    const result2 = await browser.openURL('http://example2.com');
    await window.selectTab(result2!.tab.id);

    await browser.closeTab(result2!.tab.id);
    window.openClosedTab(result2!.tab.id);

    expect(window.selectedDesktop.selectedTabContainer?.selectedTab?.id).toBe(result2!.tab.id);
  });

  test('should emit window:tab-did-resume event on reopen', async () => {
    const result = await browser.openURL('http://example.com');
    const { tab } = result!;
    await window.selectTab(tab.id);

    await browser.closeTab(tab.id);

    const eventSpy = vi.fn();
    window.eventsChannel.on('window:tab-did-resume', eventSpy);

    window.openClosedTab(tab.id);

    expect(eventSpy).toHaveBeenCalledWith(window, expect.objectContaining({ tab }));
  });

  test('should return silently when reopening a non-existent tab', async () => {
    const initialDesktop = window.selectedDesktop.id;

    expect(() => window.openClosedTab(9999 as any)).not.toThrow();

    expect(window.selectedDesktop.id).toBe(initialDesktop);
  });

  test('should switch to the tab desktop when reopening from a different desktop', async () => {
    const result = await browser.openURL('http://example.com');
    const { tab } = result!;
    await window.selectTab(tab.id);

    await browser.closeTab(tab.id);
    window.selectDesktop(2);
    expect(window.selectedDesktop.id).toBe(2);

    window.openClosedTab(tab.id);

    expect(window.selectedDesktop.id).toBe(1);
  });

  test('should handle reopen of a suspended tab (regression: unifies closed and suspended paths)', async () => {
    const result = await browser.openURL('http://example.com');
    const { tab } = result!;
    await window.selectTab(tab.id);
    await window.suspendTab(tab.id);
    expect(tab.suspended).toBe(true);

    window.openClosedTab(tab.id);

    expect(tab.suspended).toBe(false);
    expect(tab.isClosed).toBe(false);
  });

  test('window.tabs includes child container tabs', async () => {
    const parent = await browser.openURL('http://parent.com');
    const child = await browser.openURL('http://child.com', {
      parentTabContainer: parent!.tabContainer,
    });

    const tabIds = window.tabs.map((t) => t.tab.id);

    expect(tabIds).toContain(parent!.tab.id);
    expect(tabIds).toContain(child!.tab.id);
    expect(window.tabs.length).toBe(2);
  });

  test('window.tabs: child container tabs reference the child as tabContainer', async () => {
    const parent = await browser.openURL('http://parent.com');
    const child = await browser.openURL('http://child.com', {
      parentTabContainer: parent!.tabContainer,
    });

    const childEntry = window.tabs.find((t) => t.tab.id === child!.tab.id);

    expect(childEntry).toBeDefined();
    expect(childEntry!.tabContainer.id).toBe(child!.tabContainer.id);
  });

  test('window.tabs: tabs from multiple child containers across desktops', async () => {
    const d2 = window.getDesktop(2)!;

    const p1 = await browser.openURL('http://p1.com');
    await browser.openURL('http://c1.com', { parentTabContainer: p1!.tabContainer });

    d2.selectTabContainer(null);
    window.selectDesktop(2);
    const p2 = await browser.openURL('http://p2.com');
    await browser.openURL('http://c2.com', { parentTabContainer: p2!.tabContainer });

    // Switch back so both desktops are iterated
    window.selectDesktop(1);

    const allTabIds = window.tabs.map((t) => t.tab.id);
    expect(allTabIds).toContain(p1!.tab.id);
    expect(allTabIds).toContain(p2!.tab.id);
    expect(window.tabs.length).toBe(4);
  });

  test('should refuse to reopen when the container is at MAX_SPLIT_TABS active tabs', async () => {
    const first = await browser.openURL('http://a.com', { selectTab: true });
    await browser.openURL('http://b.com', { targetId: 'split-tab' });
    const third = await browser.openURL('http://c.com', { targetId: 'split-tab' });
    const container = first!.tabContainer;

    // Free a slot and refill it: the container ends up with MAX_SPLIT_TABS
    // active tabs plus the closed one we try to reopen.
    await browser.closeTab(third!.tab.id);
    expect(container.activeTabsLength).toBe(MAX_SPLIT_TABS - 1);

    await browser.openURL('http://d.com', { targetId: 'split-tab' });
    expect(container.activeTabsLength).toBe(MAX_SPLIT_TABS);
    expect(third!.tab.isClosed).toBe(true);

    const eventSpy = vi.fn();
    window.eventsChannel.on('window:tab-did-resume', eventSpy);

    window.openClosedTab(third!.tab.id);

    expect(third!.tab.isClosed).toBe(true);
    expect(eventSpy).not.toHaveBeenCalled();
    expect(container.activeTabsLength).toBe(MAX_SPLIT_TABS);

    const viewsForClosedTab = window.views.filter((v) =>
      v.viewId.startsWith(`tab-${third!.tab.id}#`),
    );
    expect(viewsForClosedTab.length).toBe(0);
  });

  test('should reopen when the container has free slots (active tabs below MAX_SPLIT_TABS)', async () => {
    const first = await browser.openURL('http://a.com', { selectTab: true });
    await browser.openURL('http://b.com', { targetId: 'split-tab' });
    const third = await browser.openURL('http://c.com', { targetId: 'split-tab' });
    const container = first!.tabContainer;

    await browser.closeTab(third!.tab.id);
    expect(container.activeTabsLength).toBe(MAX_SPLIT_TABS - 1);
    expect(third!.tab.isClosed).toBe(true);

    const eventSpy = vi.fn();
    window.eventsChannel.on('window:tab-did-resume', eventSpy);

    window.openClosedTab(third!.tab.id);

    expect(third!.tab.isClosed).toBe(false);
    expect(eventSpy).toHaveBeenCalledWith(window, expect.objectContaining({ tab: third!.tab }));
    expect(container.activeTabsLength).toBe(MAX_SPLIT_TABS);

    const viewsForReopenedTab = window.views.filter((v) =>
      v.viewId.startsWith(`tab-${third!.tab.id}#`),
    );
    expect(viewsForReopenedTab.length).toBeGreaterThan(0);
  });
});

describe('Window Desktop Lock', () => {
  let browser: Browser;
  let window: Window;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
    window.getDesktop(3)!.setPassword('s3cret');
  });

  test('unprotected desktops are never locked', () => {
    expect(window.isDesktopLocked(window.getDesktop(1)!)).toBe(false);
    expect(window.isSelectedDesktopLocked).toBe(false);
  });

  test('entering a protected desktop locks it', () => {
    window.selectDesktop(3);
    expect(window.isSelectedDesktopLocked).toBe(true);
  });

  test('protected desktops other than the selected one are locked', () => {
    expect(window.isDesktopLocked(window.getDesktop(3)!)).toBe(true);
  });

  test('wrong password keeps the desktop locked', () => {
    window.selectDesktop(3);
    expect(window.unlockSelectedDesktop('wrong')).toBe(false);
    expect(window.isSelectedDesktopLocked).toBe(true);
  });

  test('right password unlocks the selected desktop', () => {
    window.selectDesktop(3);
    const emitSpy = vi.spyOn(browser.eventsChannel, 'emit');
    expect(window.unlockSelectedDesktop('s3cret')).toBe(true);
    expect(window.isSelectedDesktopLocked).toBe(false);
    expect(emitSpy).toHaveBeenCalledWith(
      'window:desktop-lock-did-change',
      window,
      window.getDesktop(3),
    );
  });

  test('unlocking an unprotected desktop fails', () => {
    expect(window.unlockSelectedDesktop('s3cret')).toBe(false);
  });

  test('unlock is not sticky after leaving and coming back', () => {
    window.selectDesktop(3);
    window.unlockSelectedDesktop('s3cret');

    window.selectDesktop(1);
    window.selectDesktop(3);

    expect(window.isSelectedDesktopLocked).toBe(true);
  });

  test('reselecting the same desktop keeps it unlocked', () => {
    window.selectDesktop(3);
    window.unlockSelectedDesktop('s3cret');

    window.selectDesktop(3);

    expect(window.isSelectedDesktopLocked).toBe(false);
  });

  test('selecting a tab of another desktop resets the unlock', async () => {
    const result = await browser.openURL('http://example.com');
    window.selectDesktop(3);
    window.unlockSelectedDesktop('s3cret');

    await window.selectTab(result!.tab.id);
    window.selectDesktop(3);

    expect(window.isSelectedDesktopLocked).toBe(true);
  });

  test('selecting a tab of a protected desktop locks it', async () => {
    window.selectDesktop(3);
    window.unlockSelectedDesktop('s3cret');
    const result = await browser.openURL('http://example.com');
    window.selectDesktop(1);

    await window.selectTab(result!.tab.id);

    expect(window.selectedDesktop.id).toBe(3);
    expect(window.isSelectedDesktopLocked).toBe(true);
  });

  test('swapping desktops keeps the selected desktop unlocked', () => {
    window.selectDesktop(3);
    window.unlockSelectedDesktop('s3cret');

    window.swapDesktops(3, 4);

    expect(window.selectedDesktop.id).toBe(4);
    expect(window.isSelectedDesktopLocked).toBe(false);
  });

  test('setting a password on the selected desktop keeps it unlocked', () => {
    window.setDesktopPassword(1, 'other');
    expect(window.getDesktop(1)!.isProtected).toBe(true);
    expect(window.isSelectedDesktopLocked).toBe(false);
  });

  test('setting a password on the selected desktop never renders it locked', () => {
    const lockedWhenNotified: boolean[] = [];
    browser.eventsChannel.on('desktop:protection-did-change', () => {
      lockedWhenNotified.push(window.isSelectedDesktopLocked);
    });

    window.setDesktopPassword(1, 'other');

    expect(lockedWhenNotified).toEqual([false]);
  });

  test('a rejected password does not unlock the selected desktop', () => {
    window.selectDesktop(3);

    expect(window.setDesktopPassword(3, '')).toBe(false);
    expect(window.isSelectedDesktopLocked).toBe(true);
  });

  test('without a previous desktop, back goes to the first unprotected one', () => {
    const fresh = browser.createWindow(2);
    fresh.createDefaultDesktops();
    fresh.getDesktop(1)!.setPassword('other');

    expect(fresh.selectedDesktop.id).toBe(1);
    expect(fresh.isSelectedDesktopLocked).toBe(true);
    expect(fresh.fallbackDesktop?.id).toBe(2);
    expect(fresh.leaveLockedDesktop()?.id).toBe(2);
    expect(fresh.selectedDesktop.id).toBe(2);
  });

  test('setting a password on another desktop leaves it locked', () => {
    window.setDesktopPassword(2, 'other');
    expect(window.isDesktopLocked(window.getDesktop(2)!)).toBe(true);
  });

  test('setDesktopPassword fails for unknown desktops or empty passwords', () => {
    expect(window.setDesktopPassword(99, 'other')).toBe(false);
    expect(window.setDesktopPassword(2, '')).toBe(false);
  });

  test('setDesktopPassword does not replace an existing password or unlock it', () => {
    window.selectDesktop(3);

    expect(window.setDesktopPassword(3, 'other')).toBe(false);
    expect(window.getDesktop(3)!.checkPassword('s3cret')).toBe(true);
    expect(window.isSelectedDesktopLocked).toBe(true);
  });

  test('desktopVisit changes only when the selected desktop changes', () => {
    const start = window.desktopVisit;

    window.selectDesktop(1);
    expect(window.desktopVisit).toBe(start);

    window.selectDesktop(3);
    window.unlockSelectedDesktop('s3cret');
    expect(window.desktopVisit).toBe(start + 1);

    window.selectDesktop(1);
    window.selectDesktop(3);
    expect(window.desktopVisit).toBe(start + 3);
  });

  test('removeDesktopPassword needs the current password', () => {
    expect(window.removeDesktopPassword(3, 'wrong')).toBe(false);
    expect(window.getDesktop(3)!.isProtected).toBe(true);
    expect(window.removeDesktopPassword(3, 's3cret')).toBe(true);
    window.selectDesktop(3);
    expect(window.isSelectedDesktopLocked).toBe(false);
  });

  test('leaveLockedDesktop goes back to the previous desktop', () => {
    window.selectDesktop(2);
    window.selectDesktop(3);

    expect(window.leaveLockedDesktop()?.id).toBe(2);
    expect(window.selectedDesktop.id).toBe(2);
  });

  test('leaveLockedDesktop skips a protected previous desktop', () => {
    window.setDesktopPassword(2, 'other');
    window.selectDesktop(2);
    window.selectDesktop(3);

    expect(window.leaveLockedDesktop()?.id).toBe(1);
  });

  test('leaveLockedDesktop does nothing when the desktop is not locked', () => {
    window.selectDesktop(2);
    window.selectDesktop(3);
    window.unlockSelectedDesktop('s3cret');

    expect(window.leaveLockedDesktop()).toBeNull();
    expect(window.selectedDesktop.id).toBe(3);
  });

  test('leaveLockedDesktop returns null when every desktop is protected', () => {
    for (const desktop of window.desktops) {
      if (!desktop.isProtected) {
        desktop.setPassword('other');
      }
    }
    window.selectDesktop(3);

    expect(window.fallbackDesktop).toBeNull();
    expect(window.leaveLockedDesktop()).toBeNull();
    expect(window.selectedDesktop.id).toBe(3);
  });

  test('leaveLockedDesktop falls back when the previous desktop was closed', () => {
    window.selectDesktop(2);
    window.createDesktop(6);
    window.selectDesktop(6);
    window.selectDesktop(3);
    window.closeDesktop(6);

    expect(window.fallbackDesktop?.id).toBe(1);
  });
});
