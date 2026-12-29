import { expect, test, describe, beforeEach, afterEach, vi } from 'vitest';
import { Browser, partitions, Tab, Window, windowOpenHadler } from '@/core';
import { Layouts } from '../tab/layouts';
import { Menu, type HandlerDetails } from 'electron';
import fs from 'fs';
import path from 'path';
import { userDataPath } from '@/paths';
import * as core from '@/core';

describe('Browser', () => {
  let browser: Browser;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
  });

  test('should create a browser window successfully', () => {
    const w1 = browser.createWindow(1);
    expect(browser.windows.length).toBe(1);
    expect(w1).toBeDefined();
    expect(browser.getWindow(w1.id)).toBe(w1);
  });

  test('openURL in active window/desktop should create a new tabcontainer and tab', () => {
    const w = browser.createWindow(1);
    w.createDefaultDesktops();

    const desktop = w.selectedDesktop;
    expect(desktop.tabContainers.length).toBe(0);

    const result = browser.openURL('https://example.com');
    expect(result).not.toBeNull();

    expect(desktop.tabContainers.length).toBe(1);
    expect(desktop.tabContainers[0].id).toBe(1);

    expect(desktop.tabContainers[0].tabs.length).toBe(1);
  });

  test('move tab (tabcontainer) to another desktop', async () => {
    const w = browser.createWindow(1);
    w.createDefaultDesktops();

    const result = await browser.openURL('http://example.com');
    expect(result).not.toBeNull();

    expect(result!.desktop.id).toBe(1);

    browser.moveTab(result!.tab.id, 'desktop-2');

    const tabResult = browser.getTab(result!.tab.id);
    expect(tabResult).not.toBeNull();
    expect(tabResult!.desktop.id).toBe(2);

    expect(w.getDesktop(1)?.tabContainers.length).toBe(0);
    expect(w.getDesktop(2)?.tabContainers.length).toBe(1);
  });

  describe('Browser.moveTab (parent/children)', () => {
    test('moving a child tab container to another desktop detaches it from its parent', async () => {
      const w = browser.createWindow(1, { withDesktops: true });

      // desktop 1: parent (P) with a child container (C) holding a tab.
      const parent = await browser.openURL('http://parent.com', { selectTab: true });
      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
        selectTab: true,
      });
      const parentId = parent!.tabContainer.id;
      const childId = child!.tabContainer.id;

      // Sanity: C is a child of P.
      expect(parent!.tabContainer.children.map((c) => c.id)).toEqual([childId]);
      expect(child!.tabContainer.parent?.id).toBe(parentId);

      // Move the child to desktop 2.
      browser.moveTab(child!.tab.id, 'desktop-2');

      // C is no longer in the source parent.
      expect(parent!.tabContainer.children.map((c) => c.id)).toEqual([]);
      // C no longer claims P as its parent.
      expect(child!.tabContainer.parent).toBeNull();
      // C is now a top-level container in desktop 2.
      expect(w.getDesktop(2)?.tabContainers.map((tc) => tc.id)).toEqual([childId]);
    });

    test('moving a child tab to split-tab detaches the source child from its parent', async () => {
      browser.createWindow(1, { withDesktops: true });

      // desktop 1: parent (P) with a child container (C) holding a tab.
      const parent = await browser.openURL('http://parent.com', { selectTab: true });
      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
        selectTab: true,
      });
      const childId = child!.tabContainer.id;

      // Sanity: C is a child of P.
      expect(parent!.tabContainer.children.map((c) => c.id)).toEqual([childId]);
      expect(child!.tabContainer.parent?.id).toBe(parent!.tabContainer.id);

      // Move the tab inside C to split-tab in the same desktop.
      browser.moveTab(child!.tab.id, 'split-tab');

      // C is no longer a child of P (the source container is gone).
      expect(parent!.tabContainer.children.map((c) => c.id)).toEqual([]);
    });

    test('moving a top-level tab container does not affect any parent (regression)', async () => {
      const w = browser.createWindow(1, { withDesktops: true });

      // A top-level container in desktop 1 (no parent).
      const top = await browser.openURL('http://top.com', { selectTab: true });
      expect(top!.tabContainer.parent).toBeNull();

      // Move it to desktop 2.
      browser.moveTab(top!.tab.id, 'desktop-2');

      // No parent/children bookkeeping was touched (the container had none).
      expect(top!.tabContainer.parent).toBeNull();
      expect(w.getDesktop(1)?.tabContainers.length).toBe(0);
      expect(w.getDesktop(2)?.tabContainers.map((tc) => tc.id)).toEqual([top!.tabContainer.id]);
    });
  });

  describe('Browser.moveTab remove-from-parent', () => {
    test('detaches a child from its parent and promotes it to top-level of the same desktop', async () => {
      const w = browser.createWindow(1, { withDesktops: true });

      const parent = await browser.openURL('http://parent.com', { selectTab: true });
      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
        selectTab: true,
      });
      const childId = child!.tabContainer.id;

      expect(parent!.tabContainer.children.map((c) => c.id)).toEqual([childId]);
      expect(child!.tabContainer.parent?.id).toBe(parent!.tabContainer.id);
      expect(w.getDesktop(1)?.tabContainers.map((tc) => tc.id)).toEqual([parent!.tabContainer.id]);

      browser.moveTab(child!.tab.id, 'remove-from-parent');

      expect(child!.tabContainer.parent).toBeNull();
      expect(parent!.tabContainer.children.map((c) => c.id)).toEqual([]);
      expect(w.getDesktop(1)?.tabContainers.map((tc) => tc.id)).toEqual([
        parent!.tabContainer.id,
        childId,
      ]);
    });

    test('promoted container keeps its own children (grandchildren travel with it)', async () => {
      browser.createWindow(1, { withDesktops: true });

      const parent = await browser.openURL('http://parent.com', { selectTab: true });
      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
        selectTab: true,
      });
      const grandchild = await browser.openURL('http://grandchild.com', {
        parentTabContainer: child!.tabContainer,
        selectTab: true,
      });

      expect(grandchild!.tabContainer.parent?.id).toBe(child!.tabContainer.id);

      browser.moveTab(child!.tab.id, 'remove-from-parent');

      expect(child!.tabContainer.parent).toBeNull();
      expect(grandchild!.tabContainer.parent?.id).toBe(child!.tabContainer.id);
      expect(child!.tabContainer.children.map((c) => c.id)).toEqual([grandchild!.tabContainer.id]);
    });

    test('remove-from-parent on a top-level container is a no-op', async () => {
      const w = browser.createWindow(1, { withDesktops: true });

      const top = await browser.openURL('http://top.com', { selectTab: true });

      browser.moveTab(top!.tab.id, 'remove-from-parent');

      expect(top!.tabContainer.parent).toBeNull();
      expect(w.getDesktop(1)?.tabContainers.map((tc) => tc.id)).toEqual([top!.tabContainer.id]);
    });

    test('remove-from-parent with selectTab selects the promoted container and tab', async () => {
      const w = browser.createWindow(1, { withDesktops: true });

      const parent = await browser.openURL('http://parent.com', { selectTab: true });
      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
      });
      const desktop = w.getDesktop(1)!;

      expect(desktop.selectedTabContainer?.id).toBe(parent!.tabContainer.id);

      browser.moveTab(child!.tab.id, 'remove-from-parent', { selectTab: true });

      expect(desktop.selectedTabContainer?.id).toBe(child!.tabContainer.id);
      expect(child!.tabContainer.selectedTab?.id).toBe(child!.tab.id);
    });
  });

  describe('Browser.moveTab move-as-child', () => {
    test('moves a tab into a brand-new child of the requested parent container', async () => {
      const w = browser.createWindow(1, { withDesktops: true });

      // Parent lives in its own top-level container.
      const parent = await browser.openURL('http://parent.com', { selectTab: true });
      const parentTc = parent!.tabContainer;
      // Source tab lives in a different top-level container.
      const source = await browser.openURL('http://source.com', { selectTab: true });
      const sourceTc = source!.tabContainer;

      expect(parentTc.id).not.toBe(sourceTc.id);
      expect(parentTc.children).toHaveLength(0);
      expect(sourceTc.parent).toBeNull();

      browser.moveTab(source!.tab.id, 'move-as-child', { parentTabContainer: parentTc });

      // The source tab now lives in a child of parentTc.
      const moved = browser.getTab(source!.tab.id);
      expect(moved).not.toBeNull();
      expect(moved!.tabContainer.parent?.id).toBe(parentTc.id);
      expect(parentTc.children.map((c) => c.id)).toContain(moved!.tabContainer.id);
      expect(moved!.tabContainer.tabs.map((t) => t.id)).toEqual([source!.tab.id]);

      // The old source container had only one tab, so it's gone from the desktop.
      // (Its id may be recycled for the new child, so we don't assert via getTabContainer.)
      expect(w.getDesktop(1)?.tabContainers.map((tc) => tc.id)).toEqual([parentTc.id]);
      // The source container is no longer in the tree (no parent, not in desktop).
      expect(sourceTc.parent).toBeNull();
      expect(w.getDesktop(1)?.tabContainers).not.toContain(sourceTc);
    });

    test('keeps the source container alive when it still holds other tabs', async () => {
      browser.createWindow(1, { withDesktops: true });

      const parent = await browser.openURL('http://parent.com', { selectTab: true });
      const parentTc = parent!.tabContainer;

      // Source container will hold two tabs (we'll move only the second one).
      // We use split-tab so both tabs land in the same container.
      const first = await browser.openURL('http://first.com', { selectTab: true });
      const second = await browser.openURL('http://second.com', { targetId: 'split-tab' });
      const sourceTc = first!.tabContainer;

      expect(sourceTc.id).toBe(second!.tabContainer.id);
      expect(sourceTc.tabs.map((t) => t.id).sort()).toEqual([first!.tab.id, second!.tab.id].sort());

      browser.moveTab(second!.tab.id, 'move-as-child', { parentTabContainer: parentTc });

      // The source container survives with the remaining tab.
      expect(browser.getTabContainer(sourceTc.id)).not.toBeNull();
      expect(sourceTc.tabs.map((t) => t.id)).toEqual([first!.tab.id]);

      // The moved tab lives under a new child of parentTc.
      const moved = browser.getTab(second!.tab.id);
      expect(moved).not.toBeNull();
      expect(moved!.tabContainer.parent?.id).toBe(parentTc.id);
      expect(moved!.tabContainer.tabs.map((t) => t.id)).toEqual([second!.tab.id]);
    });

    test('detaches the source container from its own parent when it empties out', async () => {
      browser.createWindow(1, { withDesktops: true });

      const root = await browser.openURL('http://root.com', { selectTab: true });
      const rootTc = root!.tabContainer;

      const parent = await browser.openURL('http://parent.com', {
        parentTabContainer: rootTc,
        selectTab: true,
      });
      const parentTc = parent!.tabContainer;
      // Target for move-as-child is the root container.
      const source = await browser.openURL('http://source.com', {
        parentTabContainer: parentTc,
        selectTab: true,
      });

      expect(source!.tabContainer.parent?.id).toBe(parentTc.id);
      expect(parentTc.children.map((c) => c.id)).toContain(source!.tabContainer.id);

      browser.moveTab(source!.tab.id, 'move-as-child', { parentTabContainer: rootTc });

      // The empty source container is detached from parentTc and removed from the tree.
      // (Its id may be recycled for the new child, so we don't assert via getTabContainer.)
      expect(parentTc.children).toHaveLength(0);
      expect(source!.tabContainer.parent).toBeNull();

      // The moved tab is now inside a new child of rootTc.
      const moved = browser.getTab(source!.tab.id);
      expect(moved).not.toBeNull();
      expect(moved!.tabContainer.parent?.id).toBe(rootTc.id);
      expect(rootTc.children.map((c) => c.id)).toContain(moved!.tabContainer.id);
    });

    test('with selectTab keeps the parent container selected at the desktop level', async () => {
      const w = browser.createWindow(1, { withDesktops: true });

      const parent = await browser.openURL('http://parent.com', { selectTab: true });
      const parentTc = parent!.tabContainer;
      // Open source WITHOUT selectTab so the parent stays as the selectedTabContainer.
      const source = await browser.openURL('http://source.com');

      const desktop = w.getDesktop(1)!;
      // Sanity: the desktop still points at the parent's container, not source's.
      expect(desktop.selectedTabContainer?.id).toBe(parentTc.id);

      browser.moveTab(source!.tab.id, 'move-as-child', {
        parentTabContainer: parentTc,
        selectTab: true,
      });

      // Desktop selection stays on the parent's tc so the root view doesn't jump.
      expect(desktop.selectedTabContainer?.id).toBe(parentTc.id);
      // The moved tab is selected inside its new child.
      const moved = browser.getTab(source!.tab.id);
      expect(moved!.tabContainer.selectedTab?.id).toBe(source!.tab.id);
    });

    test('moves the tab across windows and reindexes it under the target window/desktop', async () => {
      const w1 = browser.createWindow(1, { withDesktops: true });
      // Source tab lives in window 1 (created while it's the active window).
      const source = await browser.openURL('http://source.com', { selectTab: true });
      expect(source!.window.id).toBe(1);

      // Create window 2 — this makes it the active window.
      const w2 = browser.createWindow(2, { withDesktops: true });
      const parent = await browser.openURL('http://parent.com', { selectTab: true });
      expect(parent!.window.id).toBe(2);

      browser.moveTab(source!.tab.id, 'move-as-child', {
        parentTabContainer: parent!.tabContainer,
      });

      const moved = browser.getTab(source!.tab.id);
      expect(moved).not.toBeNull();
      expect(moved!.window.id).toBe(2);
      expect(moved!.desktop.id).toBe(parent!.desktop.id);
      expect(moved!.tabContainer.parent?.id).toBe(parent!.tabContainer.id);

      // The source window no longer has the tab in its index.
      expect(w1.getDesktop(1)!.tabContainers).toHaveLength(0);
      // The target window's desktop now contains the new child under parent.
      expect(w2.getDesktop(parent!.desktop.id)!.tabContainers.map((tc) => tc.id)).toContain(
        parent!.tabContainer.id,
      );
      expect(parent!.tabContainer.children.map((c) => c.id)).toContain(moved!.tabContainer.id);
    });

    test('guard: missing parentTabContainer is a no-op', async () => {
      browser.createWindow(1, { withDesktops: true });
      const parent = await browser.openURL('http://parent.com', { selectTab: true });
      const source = await browser.openURL('http://source.com', { selectTab: true });

      const sourceTc = source!.tabContainer;
      const parentTc = parent!.tabContainer;

      browser.moveTab(source!.tab.id, 'move-as-child', { selectTab: true });

      // Tab stayed where it was.
      const stillThere = browser.getTab(source!.tab.id);
      expect(stillThere!.tabContainer.id).toBe(sourceTc.id);
      expect(parentTc.children).toHaveLength(0);
    });

    test('guard: parentTabContainer equal to the source container is a no-op', async () => {
      browser.createWindow(1, { withDesktops: true });
      // Both tabs end up in the same container via split-tab so parentTc === sourceTc.
      const a = await browser.openURL('http://a.com', { selectTab: true });
      const b = await browser.openURL('http://b.com', { targetId: 'split-tab' });

      const tc = a!.tabContainer;
      expect(tc.id).toBe(b!.tabContainer.id);

      browser.moveTab(b!.tab.id, 'move-as-child', {
        parentTabContainer: tc,
        selectTab: true,
      });

      // b is still in its original container; tc has no children yet.
      const stillThere = browser.getTab(b!.tab.id);
      expect(stillThere!.tabContainer.id).toBe(b!.tabContainer.id);
      expect(tc.children).toHaveLength(0);
      expect(tc.tabs.map((t) => t.id)).toEqual([a!.tab.id, b!.tab.id]);
    });
  });

  describe('Browser.duplicateTab (parent/children regression)', () => {
    test('duplicating a child tab to another desktop does NOT touch parent.children', async () => {
      const w = browser.createWindow(1, { withDesktops: true });

      // desktop 1: parent (P) with a child container (C) holding a tab.
      const parent = await browser.openURL('http://parent.com', { selectTab: true });
      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
        selectTab: true,
      });
      const parentId = parent!.tabContainer.id;
      const childId = child!.tabContainer.id;

      // Sanity.
      expect(parent!.tabContainer.children.map((c) => c.id)).toEqual([childId]);
      expect(child!.tabContainer.parent?.id).toBe(parentId);

      // Duplicate the child tab to desktop 2.
      const duplicate = await browser.duplicateTab(child!.tab.id, { targetId: 'desktop-2' });
      expect(duplicate).not.toBeNull();

      // Source parent/children graph is untouched.
      expect(parent!.tabContainer.children.map((c) => c.id)).toEqual([childId]);
      expect(child!.tabContainer.parent?.id).toBe(parentId);
      expect(child!.tabContainer.tabs.length).toBe(1);

      // The duplicate lives in a brand new top-level container in desktop 2.
      const desktop2 = w.getDesktop(2);
      expect(desktop2?.tabContainers.length).toBe(1);
      const dupContainer = desktop2!.tabContainers[0];
      expect(dupContainer.id).not.toBe(childId);
      expect(dupContainer.parent).toBeNull();
      expect(dupContainer.tabs.length).toBe(1);
    });

    test('duplicating a child tab via split-tab does NOT detach it from its parent', async () => {
      browser.createWindow(1, { withDesktops: true });

      // desktop 1: parent (P) with a child container (C) holding a tab.
      const parent = await browser.openURL('http://parent.com', { selectTab: true });
      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
        selectTab: true,
      });
      const childId = child!.tabContainer.id;

      // Sanity.
      expect(parent!.tabContainer.children.map((c) => c.id)).toEqual([childId]);
      expect(child!.tabContainer.parent?.id).toBe(parent!.tabContainer.id);

      // Duplicate the child tab into split-tab (same desktop). The duplicate
      // lands in the same child container (C), giving C two tabs.
      const duplicate = await browser.duplicateTab(child!.tab.id, { targetId: 'split-tab' });
      expect(duplicate).not.toBeNull();

      // The source child is still a child of P (parent/children graph intact)
      // and now holds both the original tab and the duplicate.
      expect(child!.tabContainer.parent?.id).toBe(parent!.tabContainer.id);
      expect(parent!.tabContainer.children.map((c) => c.id)).toEqual([childId]);
      expect(child!.tabContainer.tabs.length).toBe(2);
    });

    test('duplicating a top-level tab to another desktop does NOT move the source', async () => {
      const w = browser.createWindow(1, { withDesktops: true });

      // desktop 1: a top-level container with one tab.
      const top = await browser.openURL('http://top.com', { selectTab: true });
      const topId = top!.tabContainer.id;
      expect(top!.tabContainer.parent).toBeNull();

      // Duplicate it to desktop 2.
      const duplicate = await browser.duplicateTab(top!.tab.id, { targetId: 'desktop-2' });
      expect(duplicate).not.toBeNull();

      // Source desktop still owns the original top-level container with its tab.
      expect(w.getDesktop(1)?.tabContainers.map((tc) => tc.id)).toEqual([topId]);
      expect(w.getDesktop(1)?.tabContainers[0].tabs.length).toBe(1);
      expect(w.getDesktop(1)?.tabContainers[0].parent).toBeNull();

      // The duplicate is a separate top-level container in desktop 2.
      const desktop2 = w.getDesktop(2);
      expect(desktop2?.tabContainers.length).toBe(1);
      expect(desktop2?.tabContainers[0].id).not.toBe(topId);
      expect(desktop2?.tabContainers[0].parent).toBeNull();
    });

    test('duplicating with an explicit parentTabContainer puts the duplicate in a new child, leaving the source intact', async () => {
      const w = browser.createWindow(1, { withDesktops: true });

      // Source: top-level A with a tab.
      const sourceA = await browser.openURL('http://a.com', { selectTab: true });
      // Target parent: top-level B (no children yet).
      const targetB = await browser.openURL('http://b.com', { selectTab: true });

      // Duplicate A's tab, explicitly parenting the duplicate under B.
      const duplicate = await browser.duplicateTab(sourceA!.tab.id, {
        parentTabContainer: targetB!.tabContainer,
      });
      expect(duplicate).not.toBeNull();

      // Source A: untouched, still top-level, still has its one tab.
      expect(w.getDesktop(1)?.tabContainers[0].id).toBe(sourceA!.tabContainer.id);
      expect(w.getDesktop(1)?.tabContainers[0].parent).toBeNull();
      expect(sourceA!.tabContainer.tabs.length).toBe(1);

      // B: gained a new child container holding the duplicate tab.
      expect(targetB!.tabContainer.children.length).toBe(1);
      const newChild = targetB!.tabContainer.children[0];
      expect(newChild.parent?.id).toBe(targetB!.tabContainer.id);
      expect(newChild.tabs.length).toBe(1);
    });
  });

  describe('Browser.duplicateTab - after-current anchoring', () => {
    // Regression: duplicateTab used to let parseTarget anchor "after-current" to the
    // SELECTED tab container instead of the SOURCE one, so duplicating a background tab
    // dropped the copy at the end of the desktop. silent ordering bug, no error thrown.

    test("'after-current' anchors the duplicate to the source tab, not the selected one", async () => {
      const w = browser.createWindow(1, { withDesktops: true });
      const desktop = w.selectedDesktop;

      const a = await browser.openURL('http://a.com', { selectTab: true });
      const b = await browser.openURL('http://b.com', { selectTab: true });
      const c = await browser.openURL('http://c.com', { selectTab: true });
      expect(a && b && c).toBeTruthy();

      // Duplicate A while C is the selected tab.
      expect(desktop.selectedTabContainer?.id).toBe(c!.tabContainer.id);
      const dup = await browser.duplicateTab(a!.tab.id, {
        targetId: 'after-current',
        selectTab: true,
      });
      expect(dup).not.toBeNull();

      // The copy sits immediately after its source (A), not after the selected tab (C).
      expect(desktop.tabContainers.map((tc) => tc.id)).toEqual([
        a!.tabContainer.id,
        dup!.tabContainer.id,
        b!.tabContainer.id,
        c!.tabContainer.id,
      ]);
    });

    test("'after-current' still anchors to the source when the source IS the selected tab", async () => {
      const w = browser.createWindow(1, { withDesktops: true });
      const desktop = w.selectedDesktop;

      const a = await browser.openURL('http://a.com', { selectTab: true });
      const b = await browser.openURL('http://b.com', { selectTab: true });
      expect(a && b).toBeTruthy();

      expect(desktop.selectedTabContainer?.id).toBe(b!.tabContainer.id);
      const dup = await browser.duplicateTab(b!.tab.id, {
        targetId: 'after-current',
        selectTab: true,
      });
      expect(dup).not.toBeNull();

      expect(desktop.tabContainers.map((tc) => tc.id)).toEqual([
        a!.tabContainer.id,
        b!.tabContainer.id,
        dup!.tabContainer.id,
      ]);
    });

    test('cross-desktop targets ignore the source anchor', async () => {
      const w = browser.createWindow(1, { withDesktops: true });
      const desktop1 = w.getDesktop(1)!;

      const a = await browser.openURL('http://a.com', { selectTab: true });
      const b = await browser.openURL('http://b.com', { selectTab: true });
      const c = await browser.openURL('http://c.com', { selectTab: true });
      expect(a && b && c).toBeTruthy();

      const dup = await browser.duplicateTab(a!.tab.id, { targetId: 'desktop-2' });
      expect(dup).not.toBeNull();

      // Source desktop untouched — "justAfter" only applies to "after-current".
      expect(desktop1.tabContainers.map((tc) => tc.id)).toEqual([
        a!.tabContainer.id,
        b!.tabContainer.id,
        c!.tabContainer.id,
      ]);

      // Copy appended at the end of the target desktop.
      const desktop2 = w.getDesktop(2)!;
      expect(desktop2.tabContainers.map((tc) => tc.id)).toEqual([dup!.tabContainer.id]);
    });
  });

  test('duplicate a tab in the same desktop', async () => {
    const w = browser.createWindow(1, { withDesktops: true });
    const result = await browser.openURL('http://example.com');
    expect(result).not.toBeNull();

    expect(w.selectedDesktop.tabs.length).toBe(1);

    const duplicateResult = await browser.duplicateTab(result!.tab.id);
    expect(duplicateResult).not.toBeNull();
    expect(w.selectedDesktop.tabs.length).toBe(2);
  });

  test('duplicate a tab with another partition', async () => {
    const w = browser.createWindow(1, { withDesktops: true });
    const result = await browser.openURL('http://example.com');
    expect(result).not.toBeNull();

    expect(w.selectedDesktop.tabs.length).toBe(1);

    const duplicateResult = await browser.duplicateTab(result!.tab.id, {
      partitionId: partitions.private.id,
    });

    expect(duplicateResult).not.toBeNull();
    expect(w.selectedDesktop.tabs.length).toBe(2);
    expect(duplicateResult!.tab.partition.id).toBe(partitions.private.id);
  });

  test('replaceTab preserves container order, selection, and requested partition', async () => {
    const w = browser.createWindow(1, { withDesktops: true });
    const first = await browser.openURL('http://first.com', { selectTab: true });
    const target = await browser.openURL('http://target.com', { selectTab: true });
    const last = await browser.openURL('http://last.com', { selectTab: true });
    expect(first && target && last).toBeTruthy();

    const desktop = w.selectedDesktop;
    const originalContainer = target!.tabContainer;
    const originalTabId = target!.tab.id;
    const oldWebContents = target!.tab.webContents;
    const closeWebContentsSpy = vi.spyOn(oldWebContents, 'close');
    const removeSessionSpy = vi.spyOn(browser.mediaManager, 'removeSession');
    await w.selectTab(originalTabId);
    await browser.replaceTab(originalTabId, partitions.private.id);

    expect(desktop.tabContainers.map((tc) => tc.id)).toEqual([
      first!.tabContainer.id,
      originalContainer.id,
      last!.tabContainer.id,
    ]);
    expect(originalContainer.tabs).toHaveLength(1);
    expect(originalContainer.tabs[0].partition.id).toBe(partitions.private.id);
    expect(originalContainer.selectedTab).toBe(originalContainer.tabs[0]);
    expect(desktop.selectedTabContainer).toBe(originalContainer);
    expect(browser.getTab(originalTabId)).toBeNull();
    expect(browser.closedTabs.some((entry) => entry.tab.id === originalTabId)).toBe(false);
    expect(closeWebContentsSpy).toHaveBeenCalledTimes(1);
    expect(w.hasView(target!.tab.viewId)).toBe(false);
    expect(removeSessionSpy).toHaveBeenCalledWith(originalTabId);
  });

  test('replaceTab preserves an unselected tab position without changing selection', async () => {
    const w = browser.createWindow(1, { withDesktops: true });
    const selected = await browser.openURL('http://selected.com', { selectTab: true });
    const target = await browser.openURL('http://target.com');
    expect(selected && target).toBeTruthy();

    const desktop = w.selectedDesktop;
    const originalContainer = target!.tabContainer;
    const originalTabId = target!.tab.id;
    const result = await browser.replaceTab(originalTabId, partitions.private.id);

    expect(result).not.toBeNull();
    expect(originalContainer.tabs[0].partition.id).toBe(partitions.private.id);
    expect(originalContainer.selectedTab).toBeNull();
    expect(desktop.selectedTabContainer).toBe(selected!.tabContainer);
    expect(desktop.tabContainers.map((tc) => tc.id)).toEqual([
      selected!.tabContainer.id,
      originalContainer.id,
    ]);
  });

  test('replaceTab keeps the active tab container when replacing a tab selected in another container', async () => {
    const w = browser.createWindow(1, { withDesktops: true });
    const target = await browser.openURL('http://target.com', { selectTab: true });
    const active = await browser.openURL('http://active.com', { selectTab: true });
    expect(target && active).toBeTruthy();

    const desktop = w.selectedDesktop;
    const originalContainer = target!.tabContainer;
    expect(originalContainer.selectedTab?.id).toBe(target!.tab.id);
    expect(desktop.selectedTabContainer).toBe(active!.tabContainer);

    const result = await browser.replaceTab(target!.tab.id, partitions.private.id);

    expect(result).not.toBeNull();
    expect(originalContainer.selectedTab).toBe(result!.tab);
    expect(desktop.selectedTabContainer).toBe(active!.tabContainer);
  });

  test('replaceTab keeps a suspended tab suspended without loading it', async () => {
    const w = browser.createWindow(1, { withDesktops: true });
    const target = await browser.openURL('http://target.com');
    await browser.openURL('http://active.com', { selectTab: true });
    target!.tab.suspend();
    const loadURLSpy = vi.spyOn(Tab.prototype, 'loadURL');

    const result = await browser.replaceTab(target!.tab.id, partitions.private.id);

    expect(result).not.toBeNull();
    expect(result!.tab.suspended).toBe(true);
    expect(result!.tab.url).toBe(target!.tab.url);
    expect(result!.tab.partition.id).toBe(partitions.private.id);
    expect(w.hasView(result!.tab.viewId)).toBe(false);
    expect(loadURLSpy).not.toHaveBeenCalled();
  });

  test('replaceTab replaces a tab without URL only when empty tabs are allowed', async () => {
    const w = browser.createWindow(1, { withDesktops: true });
    const desktop = w.selectedDesktop;
    const tabContainer = desktop.createTabContainer(browser.idGenerator.nextTabContainerId);
    const tab = tabContainer.createTab(browser.idGenerator.nextTabId, {
      partition: partitions.private,
    });
    browser.indexTab(w, desktop, tabContainer, tab);

    expect(await browser.replaceTab(tab.id, partitions.default.id)).toBeNull();

    const result = await browser.replaceTab(tab.id, partitions.default.id, { allowEmpty: true });

    expect(result).not.toBeNull();
    expect(result!.tab.url).toBeNull();
    expect(result!.tab.partition.id).toBe(partitions.default.id);
    expect(browser.getTab(tab.id)).toBeNull();
  });

  test('replaceTab keeps a closed tab closed', async () => {
    browser.createWindow(1, { withDesktops: true });
    const target = await browser.openURL('http://target.com', { selectTab: true });
    await browser.openURL('http://active.com', { selectTab: true });
    await browser.closeTab(target!.tab.id);

    const result = await browser.replaceTab(target!.tab.id, partitions.private.id);

    expect(result).not.toBeNull();
    expect(result!.tab.isClosed).toBe(true);
    expect(result!.tab.suspended).toBe(true);
    expect(browser.closedTabs.map(({ tab }) => tab)).toContain(result!.tab);
  });

  test('replaceTab closes the tab preview of the replaced tab', async () => {
    const w = browser.createWindow(1, { withDesktops: true });
    const target = await browser.openURL('http://target.com', { selectTab: true });
    browser.openTabPreview(w, target!.tab, 'http://preview.com');
    const preview = target!.tab.tabPreview!;
    const closeWebContents = vi.spyOn(preview, 'closeWebContents');

    await browser.replaceTab(target!.tab.id, partitions.private.id);

    expect(closeWebContents).toHaveBeenCalled();
    expect(target!.tab.tabPreview).toBeNull();
    expect(w.hasView(preview.tab.viewId)).toBe(false);
  });

  test('replaceTab keeps the last accessed time of the replaced tab', async () => {
    browser.createWindow(1, { withDesktops: true });
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    const target = await browser.openURL('http://target.com');
    now.mockReturnValue(5000);

    const result = await browser.replaceTab(target!.tab.id, partitions.private.id);

    expect(result!.tab.lastAccessed).toBe(1000);
  });

  test('replaceTab keeps showing the URL of a suspended tab without page title', async () => {
    browser.createWindow(1, { withDesktops: true });
    const target = await browser.openURL('http://target.com');
    await browser.openURL('http://active.com', { selectTab: true });
    target!.tab.suspend();
    expect(target!.tab.pageTitle).toBeNull();

    const result = await browser.replaceTab(target!.tab.id, partitions.private.id);

    expect(result!.tab.title).toBe(target!.tab.url);
  });

  test('replaceTab does not attach a view for a closed tab without URL', async () => {
    const w = browser.createWindow(1, { withDesktops: true });
    const desktop = w.selectedDesktop;
    const tabContainer = desktop.createTabContainer(browser.idGenerator.nextTabContainerId);
    const tab = tabContainer.createTab(browser.idGenerator.nextTabId, {
      partition: partitions.private,
    });
    browser.indexTab(w, desktop, tabContainer, tab);
    tab.markAsClosed();

    const result = await browser.replaceTab(tab.id, partitions.default.id, { allowEmpty: true });

    expect(result!.tab.isClosed).toBe(true);
    expect(w.hasView(result!.tab.viewId)).toBe(false);
  });

  test('replaceTab refreshes the URL bar with the selected tab, not the replaced one', async () => {
    const w = browser.createWindow(1, { withDesktops: true });
    const target = await browser.openURL('http://target.com', { selectTab: true });
    const active = await browser.openURL('http://active.com', { selectTab: true });
    expect(target && active).toBeTruthy();

    vi.spyOn(browser, 'refreshMainMenu').mockResolvedValue(undefined);
    const refreshURLBar = vi.spyOn(browser.toRenderer, 'refreshURLBar');

    await browser.replaceTab(target!.tab.id, partitions.private.id);
    await new Promise<void>((resolve) => setImmediate(resolve));

    expect(refreshURLBar).toHaveBeenCalledTimes(1);
    const [winArg, dataArg] = refreshURLBar.mock.calls[0]!;
    expect(winArg).toBe(w);
    expect(dataArg!.tab).toBe(active!.tab);
  });

  test('replaceTab does not mutate an invalid or URL-less tab', async () => {
    const w = browser.createWindow(1, { withDesktops: true });
    const desktop = w.selectedDesktop;
    const tabContainer = desktop.createTabContainer(browser.idGenerator.nextTabContainerId);
    const tab = tabContainer.createTab(browser.idGenerator.nextTabId, {
      partition: partitions.default,
    });
    const tabIds = tabContainer.tabs.map((entry) => entry.id);

    expect(await browser.replaceTab(tab.id, partitions.private.id)).toBeNull();
    expect(await browser.replaceTab(999999, partitions.private.id)).toBeNull();
    expect(tabContainer.tabs.map((entry) => entry.id)).toEqual(tabIds);
    expect(tabContainer.getTab(tab.id)).toBe(tab);
  });

  test('replaceTab rejects the internal partition for normal URLs', async () => {
    browser.createWindow(1, { withDesktops: true });
    const result = await browser.openURL('http://example.com');
    expect(result).not.toBeNull();

    const originalTab = result!.tab;
    const originalUrl = originalTab.url;
    expect(await browser.replaceTab(originalTab.id, partitions.internal.id)).toBeNull();
    expect(browser.getTab(originalTab.id)?.tab).toBe(originalTab);
    expect(originalTab.url).toBe(originalUrl);
    expect(originalTab.partition.id).toBe(partitions.default.id);
  });

  test('duplicate a tab to a new window preserves the source tab partition (issue #200)', async () => {
    browser.createWindow(1, { withDesktops: true });
    const result = await browser.openURL('http://example.com', {
      partitionId: partitions.private.id,
    });
    expect(result).not.toBeNull();
    const sourceTab = result!.tab;

    expect(browser.windows.length).toBe(1);

    const duplicateResult = await browser.duplicateTab(sourceTab.id, {
      targetId: 'new-window-left',
      partitionId: sourceTab.partition.id,
    });

    expect(duplicateResult).not.toBeNull();
    expect(duplicateResult!.tab.partition.id).toBe(partitions.private.id);
    expect(browser.windows.length).toBe(2);
  });

  test('move tab to split-tab within same desktop', async () => {
    const w = browser.createWindow(1, { withDesktops: true });
    const desktop = w.selectedDesktop;

    const result1 = await browser.openURL('http://tab1.com', { selectTab: true });
    expect(result1).not.toBeNull();
    expect(desktop.tabContainers.length).toBe(1);
    expect(desktop.selectedTab!.tab.id).toBe(result1!.tab.id);

    const result2 = await browser.openURL('http://tab2.com', { selectTab: true });
    expect(result2).not.toBeNull();
    expect(desktop.tabContainers.length).toBe(2);
    expect(desktop.selectedTab!.tab.id).toBe(result2!.tab.id);

    browser.moveTab(result1!.tab.id, 'split-tab');

    expect(desktop.tabContainers.length).toBe(1);

    const tc = desktop.tabContainers[0];
    expect(tc.tabs.length).toBe(2);
    expect(tc.isSplit).toBe(true);
  });

  describe('Split Tabs', () => {
    describe('Creation', () => {
      test('should open a tab in split mode (into selected tab container)', async () => {
        const w = browser.createWindow(1, { withDesktops: true });
        const desktop = w.selectedDesktop;

        const result1 = await browser.openURL('http://example.com', { selectTab: true });
        expect(result1).not.toBeNull();

        expect(desktop.tabContainers.length).toBe(1);
        const tabContainer = desktop.tabContainers[0];
        expect(tabContainer.tabs.length).toBe(1);

        const result2 = await browser.openURL('http://example2.com', {
          targetId: 'split-tab',
        });
        expect(result2).not.toBeNull();

        expect(desktop.tabContainers.length).toBe(1);
        expect(tabContainer.tabs.length).toBe(2);
        expect(tabContainer.isSplit).toBe(true);
      });

      test('should not allow more than 3 tabs in a tab container', async () => {
        const w = browser.createWindow(1, { withDesktops: true });
        const desktop = w.selectedDesktop;

        const result1 = await browser.openURL('http://example.com', { selectTab: true });
        expect(result1).not.toBeNull();

        const tabContainer = result1!.tabContainer;
        expect(tabContainer.tabs.length).toBe(1);

        const result2 = await browser.openURL('http://example2.com', {
          targetId: 'split-tab',
        });
        expect(result2).not.toBeNull();
        expect(tabContainer.tabs.length).toBe(2);

        const result3 = await browser.openURL('http://example3.com', {
          targetId: 'split-tab',
        });
        expect(result3).not.toBeNull();
        expect(tabContainer.tabs.length).toBe(3);

        const result4 = await browser.openURL('http://example3.com', {
          targetId: 'split-tab',
        });

        expect(result4!.tabContainer).not.toBe(tabContainer);
        expect(tabContainer.tabs.length).toBe(3);

        expect(desktop.tabContainers.length).toBe(2);
      });
    });

    describe('Rotation', () => {
      test('should rotate tabs clockwise', async () => {
        browser.createWindow(1, { withDesktops: true });

        const result1 = await browser.openURL('http://tab1.com', { selectTab: true });
        await browser.openURL('http://tab2.com', {
          targetId: 'split-tab',
        });

        const tabContainer = result1!.tabContainer;
        const tabsBefore = tabContainer.tabs.map((t) => t.id);

        tabContainer.rotateTabs(true);

        const tabsAfter = tabContainer.tabs.map((t) => t.id);
        expect(tabsAfter[0]).toBe(tabsBefore[1]);
        expect(tabsAfter[1]).toBe(tabsBefore[0]);
      });

      test('should rotate tabs counter-clockwise', async () => {
        browser.createWindow(1, { withDesktops: true });

        const result1 = await browser.openURL('http://tab1.com', { selectTab: true });
        await browser.openURL('http://tab2.com', {
          targetId: 'split-tab',
        });

        const tabContainer = result1!.tabContainer;
        const tabsBefore = tabContainer.tabs.map((t) => t.id);

        tabContainer.rotateTabs(false);

        const tabsAfter = tabContainer.tabs.map((t) => t.id);
        expect(tabsAfter[0]).toBe(tabsBefore[1]);
        expect(tabsAfter[1]).toBe(tabsBefore[0]);
      });

      test('should not rotate when only one tab', async () => {
        browser.createWindow(1, { withDesktops: true });

        const result = await browser.openURL('http://tab1.com');

        const tabContainer = result!.tabContainer;
        const tabsBefore = tabContainer.tabs.map((t) => t.id);

        tabContainer.rotateTabs(true);

        const tabsAfter = tabContainer.tabs.map((t) => t.id);
        expect(tabsAfter).toEqual(tabsBefore);
      });
    });

    describe('Layout', () => {
      test('should change layout from vertical to horizontal', async () => {
        browser.createWindow(1, { withDesktops: true });

        const result1 = await browser.openURL('http://tab1.com', { selectTab: true });
        await browser.openURL('http://tab2.com', {
          targetId: 'split-tab',
        });

        const tabContainer = result1!.tabContainer;
        expect(tabContainer.layout.id).toBe('vertical');

        tabContainer.setLayout(Layouts['horizontal']);

        expect(tabContainer.layout.id).toBe('horizontal');
      });

      test('should change split sizes within limits', async () => {
        browser.createWindow(1, { withDesktops: true });

        const result1 = await browser.openURL('http://tab1.com', { selectTab: true });
        await browser.openURL('http://tab2.com', {
          targetId: 'split-tab',
        });

        const tabContainer = result1!.tabContainer;
        expect(tabContainer.splitSizes).toEqual({ primary: 50, secondary: 50 });

        tabContainer.setSplitSize('primary', 64.37);
        expect(tabContainer.splitSizes).toEqual({ primary: 64.4, secondary: 50 });

        tabContainer.setSplitSize('secondary', 5);
        expect(tabContainer.splitSizes.secondary).toBe(20);

        tabContainer.setSplitSize('primary', 95);
        expect(tabContainer.splitSizes.primary).toBe(80);

        tabContainer.resetSplitSize('primary');
        expect(tabContainer.splitSizes.primary).toBe(50);
      });
    });

    describe('Unsplit', () => {
      test('should unsplit tab container - separates tabs into different containers', async () => {
        const w = browser.createWindow(1, { withDesktops: true });
        const desktop = w.selectedDesktop;

        const result1 = await browser.openURL('http://tab1.com', { selectTab: true });
        const result2 = await browser.openURL('http://tab2.com', {
          targetId: 'split-tab',
        });

        const originalTabContainer = result1!.tabContainer;
        const tabToMove = result2!.tab;

        expect(desktop.tabContainers.length).toBe(1);
        expect(originalTabContainer.tabs.length).toBe(2);

        browser.unsplitTabContainer(originalTabContainer.id);

        expect(desktop.tabContainers.length).toBe(2);
        expect(originalTabContainer.tabs.length).toBe(1);
        expect(originalTabContainer.isSplit).toBe(false);

        const newTabContainer = desktop.tabContainers.find(
          (tc) => tc.id !== originalTabContainer.id,
        );
        expect(newTabContainer).toBeDefined();
        expect(newTabContainer!.tabs.length).toBe(1);
        expect(newTabContainer!.tabs[0].id).toBe(tabToMove.id);

        expect(newTabContainer!.selectedTab?.id).toBe(tabToMove.id);
      });

      test('should not unsplit when tab container is not split', async () => {
        const w = browser.createWindow(1, { withDesktops: true });
        const desktop = w.selectedDesktop;

        const result = await browser.openURL('http://tab1.com');

        const tabContainer = result!.tabContainer;
        expect(tabContainer.tabs.length).toBe(1);
        expect(tabContainer.isSplit).toBe(false);

        browser.unsplitTabContainer(tabContainer.id);

        expect(desktop.tabContainers.length).toBe(1);
        expect(tabContainer.tabs.length).toBe(1);
      });

      test('unsplit after layout change should work correctly', async () => {
        const w = browser.createWindow(1, { withDesktops: true });
        const desktop = w.selectedDesktop;

        const result1 = await browser.openURL('http://tab1.com', { selectTab: true });
        const result2 = await browser.openURL('http://tab2.com', {
          targetId: 'split-tab',
        });

        const tabContainer = result1!.tabContainer;
        tabContainer.setLayout(Layouts['horizontal']);
        expect(tabContainer.layout.id).toBe('horizontal');

        const tabToMoveId = result2!.tab.id;

        browser.unsplitTabContainer(tabContainer.id);

        expect(desktop.tabContainers.length).toBe(2);
        expect(tabContainer.isSplit).toBe(false);

        const newTabContainer = desktop.tabContainers.find((tc) => tc.id !== tabContainer.id);
        expect(newTabContainer!.tabs[0].id).toBe(tabToMoveId);
      });
    });

    describe('Selection', () => {
      test('isSplit should return false for single tab and true for split', async () => {
        browser.createWindow(1, { withDesktops: true });

        const result1 = await browser.openURL('http://tab1.com', { selectTab: true });
        const tabContainer = result1!.tabContainer;

        expect(tabContainer.tabs.length).toBe(1);

        await browser.openURL('http://tab2.com', {
          targetId: 'split-tab',
        });

        expect(tabContainer.tabs.length).toBe(2);
      });

      test('openURL with selectTab should select the new tab in split', async () => {
        browser.createWindow(1, { withDesktops: true });

        await browser.openURL('http://tab1.com', { selectTab: true });
        const result2 = await browser.openURL('http://tab2.com', {
          targetId: 'split-tab',
          selectTab: true,
        });

        expect(result2!.tabContainer.selectedTab?.id).toBe(result2!.tab.id);
      });
    });
  });

  describe('Browser.openURL with parentTabContainer', () => {
    test('new tabContainer has its parent set to the provided parentTabContainer', async () => {
      browser.createWindow(1, { withDesktops: true });
      const parent = await browser.openURL('http://parent.com');
      expect(parent).not.toBeNull();

      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
      });
      expect(child).not.toBeNull();
      expect(child!.tabContainer.parent).toBe(parent!.tabContainer);
    });

    test('new tabContainer is added to parentTabContainer.children', async () => {
      browser.createWindow(1, { withDesktops: true });
      const parent = await browser.openURL('http://parent.com');

      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
      });

      expect(parent!.tabContainer.children).toContain(child!.tabContainer);
      expect(parent!.tabContainer.children.length).toBe(1);
    });

    test('child is registered in parent.children but NOT in desktop.tabContainers', async () => {
      browser.createWindow(1, { withDesktops: true });
      const w = browser.activeWindow!;
      const parent = await browser.openURL('http://parent.com');

      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
      });

      expect(child!.tabContainer.parent).toBe(parent!.tabContainer);
      expect(parent!.tabContainer.children).toContain(child!.tabContainer);
      expect(w.selectedDesktop.tabContainers).toContain(parent!.tabContainer);
      expect(w.selectedDesktop.tabContainers).not.toContain(child!.tabContainer);
    });

    test('child is findable via browser.getTabContainer (indexed independently of desktop)', async () => {
      browser.createWindow(1, { withDesktops: true });
      const parent = await browser.openURL('http://parent.com');

      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
      });

      const lookup = browser.getTabContainer(child!.tabContainer.id);
      expect(lookup).not.toBeNull();
      expect(lookup!.tabContainer.id).toBe(child!.tabContainer.id);
    });

    test('without parentTabContainer, the new tabContainer has parent === null (regression)', async () => {
      browser.createWindow(1, { withDesktops: true });
      const first = await browser.openURL('http://first.com');
      expect(first).not.toBeNull();
      expect(first!.tabContainer.parent).toBeNull();
      expect(first!.tabContainer.children).toEqual([]);
    });

    test('the tab inside the new child tabContainer is created normally and can be closed', async () => {
      browser.createWindow(1, { withDesktops: true });
      const parent = await browser.openURL('http://parent.com');

      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
      });

      const childTabId = child!.tab.id;
      expect(childTabId).toBeDefined();
      expect(child!.tabContainer.tabs.length).toBe(1);

      const closed = await browser.closeTab(childTabId);
      expect(closed).toBe(true);
    });

    test('2nd child is appended to parent.children in insertion order', async () => {
      browser.createWindow(1, { withDesktops: true });

      const parent = await browser.openURL('http://parent.com');
      const c1 = await browser.openURL('http://c1.com', {
        parentTabContainer: parent!.tabContainer,
      });
      const c2 = await browser.openURL('http://c2.com', {
        parentTabContainer: parent!.tabContainer,
      });

      expect(parent!.tabContainer.children.map((tc) => tc.id)).toEqual([
        c1!.tabContainer.id,
        c2!.tabContainer.id,
      ]);
    });

    test('3-level hierarchy lives entirely in parent.children chain (not in desktop.tabContainers)', async () => {
      browser.createWindow(1, { withDesktops: true });
      const w = browser.activeWindow!;

      const root = await browser.openURL('http://root.com');
      const mid = await browser.openURL('http://mid.com', {
        parentTabContainer: root!.tabContainer,
      });
      const leaf = await browser.openURL('http://leaf.com', {
        parentTabContainer: mid!.tabContainer,
      });

      expect(root!.tabContainer.children.map((tc) => tc.id)).toEqual([mid!.tabContainer.id]);
      expect(mid!.tabContainer.children.map((tc) => tc.id)).toEqual([leaf!.tabContainer.id]);
      expect(w.selectedDesktop.tabContainers.map((tc) => tc.id)).toEqual([root!.tabContainer.id]);
    });

    test('closing a child tab soft-closes it and keeps it in parent.children', async () => {
      browser.createWindow(1, { withDesktops: true });
      const parent = await browser.openURL('http://parent.com');

      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
      });
      expect(parent!.tabContainer.children).toContain(child!.tabContainer);

      const closed = await browser.closeTab(child!.tab.id);
      expect(closed).toBe(true);
      expect(child!.tab.isClosed).toBe(true);
      expect(parent!.tabContainer.children).toContain(child!.tabContainer);
    });
  });

  describe('Browser.openURL selectDesktop side-effect', () => {
    let browser: Browser;
    let window: Window;

    beforeEach(() => {
      browser = new Browser();
      partitions.init();
      window = browser.createWindow(1, { withDesktops: true });
    });

    test('selectTab: true on the current desktop leaves window.selectedDesktop unchanged', async () => {
      expect(window.selectedDesktop.id).toBe(1);

      const opened = await browser.openURL('http://example.com', {
        selectTab: true,
        targetId: 'desktop-1',
      });
      expect(opened).not.toBeNull();

      expect(window.selectedDesktop.id).toBe(1);
    });

    test("selectTab: true with targetId: 'desktop-2' switches the window's selectedDesktop to desktop 2", async () => {
      const opened = await browser.openURL('http://example.com', {
        targetId: 'desktop-2',
        selectTab: true,
      });
      expect(opened).not.toBeNull();

      expect(window.selectedDesktop.id).toBe(2);
    });

    test("selectTab: true with targetId: 'window-2' (when window 2 exists) does NOT change window 1's selectedDesktop", async () => {
      const window2 = browser.createWindow(2, { withDesktops: true });
      expect(window2.id).toBe(2);

      const opened = await browser.openURL('http://example.com', {
        targetId: 'window-2',
        selectTab: true,
      });
      expect(opened).not.toBeNull();

      expect(window.selectedDesktop.id).toBe(1);
    });

    test("selectTab NOT set with targetId: 'desktop-2' does NOT switch the window's selectedDesktop", async () => {
      const opened = await browser.openURL('http://example.com', {
        targetId: 'desktop-2',
      });
      expect(opened).not.toBeNull();

      expect(window.selectedDesktop.id).toBe(1);
    });
  });

  describe('Browser.closeTab cascade (parent/children)', () => {
    async function createParentWithChildren(childCount: number) {
      const parent = await browser.openURL('http://parent.com');
      expect(parent).not.toBeNull();
      const children: NonNullable<Awaited<ReturnType<typeof browser.openURL>>>[] = [];
      for (let i = 0; i < childCount; i++) {
        const child = await browser.openURL(`http://child${i}.com`, {
          parentTabContainer: parent!.tabContainer,
        });
        expect(child).not.toBeNull();
        children.push(child!);
      }
      return { parent: parent!, children };
    }

    test('closing the parent tab marks all child tabs as closed (soft close, non-private)', async () => {
      browser.createWindow(1, { withDesktops: true });
      const { parent, children } = await createParentWithChildren(2);

      const closed = await browser.closeTab(parent.tab.id);
      expect(closed).toBe(true);

      for (const child of children) {
        for (const tab of child.tabContainer.tabs) {
          expect(tab.isClosed).toBe(true);
        }
      }
    });

    test('closing the parent tab soft-closes every child (children remain in parent.children)', async () => {
      browser.createWindow(1, { withDesktops: true });
      const { parent, children } = await createParentWithChildren(2);

      await browser.closeTab(parent.tab.id);

      for (const child of children) {
        expect(parent.tabContainer.children).toContain(child.tabContainer);
        for (const tab of child.tabContainer.tabs) {
          expect(tab.isClosed).toBe(true);
        }
      }
    });

    test('cascade closes tabs across multiple children (2+ children)', async () => {
      browser.createWindow(1, { withDesktops: true });
      const { parent, children } = await createParentWithChildren(3);

      await browser.closeTab(parent.tab.id);

      const totalChildTabs = children.reduce((sum, c) => sum + c.tabContainer.tabs.length, 0);
      expect(totalChildTabs).toBe(3);

      const allClosed = children.every((c) => c.tabContainer.tabs.every((t) => t.isClosed));
      expect(allClosed).toBe(true);
    });

    test('3-level cascade: closing root closes mid and leaf (children stay in the tree)', async () => {
      browser.createWindow(1, { withDesktops: true });
      const root = await browser.openURL('http://root.com');
      const mid = await browser.openURL('http://mid.com', {
        parentTabContainer: root!.tabContainer,
      });
      const leaf = await browser.openURL('http://leaf.com', {
        parentTabContainer: mid!.tabContainer,
      });

      await browser.closeTab(root!.tab.id);

      for (const tab of mid!.tabContainer.tabs) {
        expect(tab.isClosed).toBe(true);
      }
      for (const tab of leaf!.tabContainer.tabs) {
        expect(tab.isClosed).toBe(true);
      }
      expect(mid!.tabContainer.children).toContain(leaf!.tabContainer);
      expect(root!.tabContainer.children).toContain(mid!.tabContainer);
    });

    test('closing a child tab soft-closes it but keeps it in parent.children', async () => {
      browser.createWindow(1, { withDesktops: true });
      const { parent, children } = await createParentWithChildren(2);
      const targetChild = children[0];

      const closed = await browser.closeTab(targetChild.tab.id);
      expect(closed).toBe(true);

      expect(targetChild.tab.isClosed).toBe(true);
      expect(parent.tabContainer.children).toContain(targetChild.tabContainer);
      expect(parent.tabContainer.children).toContain(children[1].tabContainer);
    });

    test('closing a child tab does NOT affect its siblings', async () => {
      browser.createWindow(1, { withDesktops: true });
      const { parent, children } = await createParentWithChildren(2);
      const sibling = children[1];

      await browser.closeTab(children[0].tab.id);

      for (const tab of sibling.tabContainer.tabs) {
        expect(tab.isClosed).toBe(false);
      }
      expect(parent.tabContainer.children).toContain(sibling.tabContainer);
    });

    test('closing a child tab DOES cascade to its own children (grandchildren stay in tree)', async () => {
      browser.createWindow(1, { withDesktops: true });
      const root = await browser.openURL('http://root.com');
      const mid = await browser.openURL('http://mid.com', {
        parentTabContainer: root!.tabContainer,
      });
      const leaf = await browser.openURL('http://leaf.com', {
        parentTabContainer: mid!.tabContainer,
      });

      await browser.closeTab(mid!.tab.id);

      for (const tab of leaf!.tabContainer.tabs) {
        expect(tab.isClosed).toBe(true);
      }
      expect(mid!.tabContainer.children).toContain(leaf!.tabContainer);
    });

    test('closeTab on an already-closed tab returns false and leaves parent.children untouched', async () => {
      browser.createWindow(1, { withDesktops: true });
      const { parent, children } = await createParentWithChildren(1);
      const child = children[0];

      const first = await browser.closeTab(child.tab.id);
      expect(first).toBe(true);
      expect(parent.tabContainer.children).toContain(child.tabContainer);

      const second = await browser.closeTab(child.tab.id);
      expect(second).toBe(false);
      expect(parent.tabContainer.children).toContain(child.tabContainer);
      expect(parent.tabContainer.children.length).toBe(1);
    });

    test('container with no parent and no children: closing its tab is a no-op for relationships', async () => {
      browser.createWindow(1, { withDesktops: true });
      const lone = await browser.openURL('http://lone.com');
      expect(lone!.tabContainer.parent).toBeNull();
      expect(lone!.tabContainer.children).toEqual([]);

      const closed = await browser.closeTab(lone!.tab.id);
      expect(closed).toBe(true);
      expect(lone!.tab.isClosed).toBe(true);
      expect(lone!.tabContainer.parent).toBeNull();
      expect(lone!.tabContainer.children).toEqual([]);
    });

    test('closing every tab in a child one-by-one: child ends with all isClosed and persists in parent.children', async () => {
      browser.createWindow(1, { withDesktops: true });
      const parent = await browser.openURL('http://parent.com');
      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
        selectTab: true,
      });
      const childTc = child!.tabContainer;
      const firstChildTab = child!.tab;

      expect(childTc.tabs.length).toBe(1);
      expect(parent!.tabContainer.children).toContain(childTc);

      const secondTab = await browser.openURL('http://second.com', {
        targetId: 'split-tab',
      });
      expect(secondTab).not.toBeNull();
      expect(childTc.tabs.length).toBe(2);

      await browser.closeTab(firstChildTab.id);
      await browser.closeTab(secondTab!.tab.id);

      expect(childTc.tabs.every((t) => t.isClosed)).toBe(true);
      expect(childTc.isClosed).toBe(true);
      expect(parent!.tabContainer.children).toContain(childTc);
    });

    test('private partition child: cascade removes child from parent.children and from index', async () => {
      browser.createWindow(1, { withDesktops: true });

      const parent = await browser.openURL('http://parent.com');
      const privateChild = await browser.openURL('http://private.com', {
        parentTabContainer: parent!.tabContainer,
        partitionId: partitions.private.id,
      });
      expect(privateChild!.tab.partition.private).toBe(true);

      expect(parent!.tabContainer.children).toContain(privateChild!.tabContainer);
      expect(browser.getTab(privateChild!.tab.id)).not.toBeNull();

      await browser.closeTab(parent!.tab.id);

      expect(browser.getTabContainer(privateChild!.tabContainer.id)).toBeNull();
      expect(browser.getTab(privateChild!.tab.id)).toBeNull();
      expect(parent!.tabContainer.children).not.toContain(privateChild!.tabContainer);
    });

    test('mixed partition child: private tab unindexed, non-private tab soft-closed, child stays in parent', async () => {
      browser.createWindow(1, { withDesktops: true });

      const parent = await browser.openURL('http://parent.com');
      const mixedChild = await browser.openURL('http://non-private.com', {
        parentTabContainer: parent!.tabContainer,
        selectTab: true,
      });
      const childTc = mixedChild!.tabContainer;

      const privateTabResult = await browser.openURL('http://private.com', {
        targetId: 'split-tab',
        partitionId: partitions.private.id,
      });
      expect(privateTabResult).not.toBeNull();
      expect(privateTabResult!.tabContainer).toBe(childTc);
      expect(privateTabResult!.tab.partition.private).toBe(true);

      const nonPrivateTab = mixedChild!.tab;
      const privateTab = privateTabResult!.tab;

      expect(childTc.tabs.length).toBe(2);
      expect(childTc.tabs).toContain(nonPrivateTab);
      expect(childTc.tabs).toContain(privateTab);

      await browser.closeTab(parent!.tab.id);

      const nonPrivateLookup = browser.getTab(nonPrivateTab.id);
      const privateLookup = browser.getTab(privateTab.id);

      expect(privateLookup).toBeNull();
      expect(nonPrivateLookup).not.toBeNull();
      expect(nonPrivateLookup!.tab.isClosed).toBe(true);

      // The child still has the soft-closed non-private tab, so it stays
      // in parent.children. Only when a container is fully emptied does
      // permanentlyCloseTab detach it from its parent.
      expect(parent!.tabContainer.children).toContain(childTc);
    });
  });

  describe('Browser.closed-tabs history is bounded (trimClosedTabs)', () => {
    async function openAndCount(
      total: number,
    ): Promise<NonNullable<Awaited<ReturnType<typeof browser.openURL>>>[]> {
      const opened: NonNullable<Awaited<ReturnType<typeof browser.openURL>>>[] = [];
      for (let i = 0; i < total; i++) {
        const result = await browser.openURL(`http://bound${i}.com`);
        expect(result).not.toBeNull();
        opened.push(result!);
      }
      return opened;
    }

    test('trims after closeTab returns, not inside it', async () => {
      browser.createWindow(1, { withDesktops: true });
      const opened = await openAndCount(31);

      for (const result of opened) {
        await browser.closeTab(result.tab.id);
      }

      expect(browser.closedTabs.length).toBe(31);

      await browser.scheduleTrimClosedTabs();

      expect(browser.closedTabs.length).toBe(30);
      expect(browser.getTab(opened[0]!.tab.id)).toBeNull();
    });

    test('coalesces several closes into a single trim', async () => {
      browser.createWindow(1, { withDesktops: true });
      const opened = await openAndCount(35);
      const trimSpy = vi.spyOn(browser, 'trimClosedTabs');

      for (const result of opened) {
        await browser.closeTab(result.tab.id);
      }
      await browser.scheduleTrimClosedTabs();

      expect(trimSpy).toHaveBeenCalledTimes(1);
      expect(browser.closedTabs.length).toBe(30);
    });

    test('keeps every closed tab when under the cap', async () => {
      browser.createWindow(1, { withDesktops: true });
      const opened = await openAndCount(10);

      for (const result of opened) {
        await browser.closeTab(result.tab.id);
      }
      await browser.scheduleTrimClosedTabs();

      expect(browser.closedTabs.length).toBe(10);
    });

    test('drops the oldest closed tab once the cap is exceeded (30 by default)', async () => {
      browser.createWindow(1, { withDesktops: true });
      const opened = await openAndCount(35);

      const oldestIds = opened.slice(0, 5).map((result) => result.tab.id);
      const newestIds = opened.slice(-5).map((result) => result.tab.id);

      for (const result of opened) {
        await browser.closeTab(result.tab.id);
      }
      await browser.scheduleTrimClosedTabs();

      // The list is bounded: the 5 oldest are permanently gone, the rest remain.
      expect(browser.closedTabs.length).toBe(30);
      for (const id of oldestIds) {
        expect(browser.getTab(id)).toBeNull();
      }
      for (const id of newestIds) {
        const entry = browser.getTab(id);
        expect(entry).not.toBeNull();
        expect(entry!.tab.isClosed).toBe(true);
      }
    });

    test('mostRecentlyClosedTab still returns the newest entry after trimming', async () => {
      browser.createWindow(1, { withDesktops: true });
      const opened = await openAndCount(35);
      const lastTabId = opened[opened.length - 1]!.tab.id;

      for (const result of opened) {
        await browser.closeTab(result.tab.id);
      }
      await browser.scheduleTrimClosedTabs();

      // Several closings land in the same millisecond; the meaningful
      // invariant is that it returns a tab with the greatest closedAt.
      const mostRecent = browser.mostRecentlyClosedTab;
      const maxClosedAt = Math.max(...browser.closedTabs.map((r) => r.tab.closedAt ?? 0));
      expect(mostRecent).not.toBeNull();
      expect(mostRecent!.tab.closedAt).toBe(maxClosedAt);

      // The very last tab closed survives the trim (only the oldest are dropped).
      expect(browser.getTab(lastTabId)).not.toBeNull();
    });
  });

  describe('windowOpenHadler (parentTabContainer)', () => {
    function makeDetails(overrides: Partial<HandlerDetails> = {}): HandlerDetails {
      return {
        url: 'http://example.com',
        frameName: '',
        features: '',
        disposition: 'foreground-tab',
        ...overrides,
      } as HandlerDetails;
    }

    test('foreground-tab calls openURL with selectTab: true and the parentTabContainer', async () => {
      browser.createWindow(1, { withDesktops: true });
      const parent = await browser.openURL('http://parent.com');
      const openURLSpy = vi.spyOn(browser, 'openURL').mockResolvedValue(null);

      const response = windowOpenHadler(
        browser,
        makeDetails({ url: 'http://child.com', disposition: 'foreground-tab' }),
        parent!.tabContainer,
      );

      expect(response).toEqual({ action: 'deny' });
      expect(openURLSpy).toHaveBeenCalledWith('http://child.com', {
        targetId: 'current-desktop-window',
        selectTab: true,
        parentTabContainer: parent!.tabContainer,
      });
    });

    test('background-tab calls openURL with parentTabContainer but NOT selectTab', async () => {
      browser.createWindow(1, { withDesktops: true });
      const parent = await browser.openURL('http://parent.com');
      const openURLSpy = vi.spyOn(browser, 'openURL').mockResolvedValue(null);

      const response = windowOpenHadler(
        browser,
        makeDetails({ url: 'http://child.com', disposition: 'background-tab' }),
        parent!.tabContainer,
      );

      expect(response).toEqual({ action: 'deny' });
      expect(openURLSpy).toHaveBeenCalledWith('http://child.com', {
        targetId: 'current-desktop-window',
        parentTabContainer: parent!.tabContainer,
      });

      const passedProps = openURLSpy.mock.calls[0][1] as Record<string, unknown>;
      expect(passedProps).not.toHaveProperty('selectTab');
    });

    test('new-window with popup features (width=/height=) returns action: allow and does NOT call openURL', async () => {
      browser.createWindow(1, { withDesktops: true });
      const parent = await browser.openURL('http://parent.com');
      const openURLSpy = vi.spyOn(browser, 'openURL').mockResolvedValue(null);

      const response = windowOpenHadler(
        browser,
        makeDetails({
          url: 'http://popup.com',
          disposition: 'new-window',
          features: 'width=600,height=400',
        }),
        parent!.tabContainer,
      );

      expect(response).toEqual({ action: 'allow' });
      expect(openURLSpy).not.toHaveBeenCalled();
    });

    test('new-window WITHOUT popup features (no width=/height=) calls openURL with targetId: new-window and does NOT pass parentTabContainer', async () => {
      browser.createWindow(1, { withDesktops: true });
      const parent = await browser.openURL('http://parent.com');
      const openURLSpy = vi.spyOn(browser, 'openURL').mockResolvedValue(null);

      const response = windowOpenHadler(
        browser,
        makeDetails({
          url: 'http://newwin.com',
          disposition: 'new-window',
          features: '',
        }),
        parent!.tabContainer,
      );

      expect(response).toEqual({ action: 'deny' });
      expect(openURLSpy).toHaveBeenCalledWith('http://newwin.com', {
        targetId: 'new-window',
      });
    });

    test('without parentTabContainer (undefined) still works and passes undefined through to openURL', async () => {
      browser.createWindow(1, { withDesktops: true });
      const openURLSpy = vi.spyOn(browser, 'openURL').mockResolvedValue(null);

      const response = windowOpenHadler(
        browser,
        makeDetails({ url: 'http://x.com', disposition: 'foreground-tab' }),
      );

      expect(response).toEqual({ action: 'deny' });
      expect(openURLSpy).toHaveBeenCalledWith('http://x.com', {
        targetId: 'current-desktop-window',
        selectTab: true,
        parentTabContainer: undefined,
      });
    });

    test('unknown disposition returns action: deny and does NOT call openURL', async () => {
      browser.createWindow(1, { withDesktops: true });
      const parent = await browser.openURL('http://parent.com');
      const openURLSpy = vi.spyOn(browser, 'openURL').mockResolvedValue(null);

      const response = windowOpenHadler(
        browser,
        makeDetails({
          url: 'http://x.com',
          disposition: 'other' as HandlerDetails['disposition'],
        }),
        parent!.tabContainer,
      );

      expect(response).toEqual({ action: 'deny' });
      expect(openURLSpy).not.toHaveBeenCalled();
    });
  });

  describe('Tab Index', () => {
    test('getTab returns indexed result after openURL', async () => {
      browser.createWindow(1, { withDesktops: true });
      const result = await browser.openURL('http://example.com');
      expect(result).not.toBeNull();

      const lookup = browser.getTab(result!.tab.id);
      expect(lookup).not.toBeNull();
      expect(lookup!.tab.id).toBe(result!.tab.id);
      expect(lookup!.window.id).toBe(result!.window.id);
      expect(lookup!.desktop.id).toBe(result!.desktop.id);
      expect(lookup!.tabContainer.id).toBe(result!.tabContainer.id);
    });

    test('getTab returns null for unknown tab id', () => {
      expect(browser.getTab(99999 as any)).toBeNull();
    });

    test('getTab indexes after closeTab', async () => {
      browser.createWindow(1, { withDesktops: true });
      const result = await browser.openURL('http://example.com');
      expect(result).not.toBeNull();

      const tabId = result!.tab.id;
      expect(browser.getTab(tabId)).not.toBeNull();

      await browser.closeTab(tabId);
      expect(browser.getTab(tabId)).not.toBeNull();
    });

    test('getTab indexes multiple tabs correctly', async () => {
      browser.createWindow(1, { withDesktops: true });
      const result1 = await browser.openURL('http://example1.com');
      const result2 = await browser.openURL('http://example2.com');

      await browser.closeTab(result1!.tab.id);
      expect(browser.getTab(result1!.tab.id)).not.toBeNull();
      expect(browser.getTab(result2!.tab.id)).not.toBeNull();
    });

    test('getTabByWebContentsId finds tab by its webContentsId', async () => {
      browser.createWindow(1, { withDesktops: true });
      const result = await browser.openURL('http://example.com');
      expect(result).not.toBeNull();

      const wcId = result!.tab.webContentsId;
      const lookup = browser.getTabByWebContentsId(wcId);
      expect(lookup).not.toBeNull();
      expect(lookup!.tab.id).toBe(result!.tab.id);
    });

    test('getTabByWebContentsId returns null for unknown id', () => {
      expect(browser.getTabByWebContentsId(99999)).toBeNull();
    });

    test('getTabContainer returns indexed result after openURL', async () => {
      browser.createWindow(1, { withDesktops: true });
      const result = await browser.openURL('http://example.com');
      expect(result).not.toBeNull();

      const lookup = browser.getTabContainer(result!.tabContainer.id);
      expect(lookup).not.toBeNull();
      expect(lookup!.tabContainer.id).toBe(result!.tabContainer.id);
      expect(lookup!.window.id).toBe(result!.window.id);
      expect(lookup!.desktop.id).toBe(result!.desktop.id);
    });

    test('getTabContainer returns null for unknown id', () => {
      expect(browser.getTabContainer(99999 as any)).toBeNull();
    });

    test('getTabContainer stil indexed after close last tab', async () => {
      browser.createWindow(1, { withDesktops: true });
      const result = await browser.openURL('http://example.com');
      expect(result).not.toBeNull();

      const tcId = result!.tabContainer.id;
      expect(browser.getTabContainer(tcId)).not.toBeNull();

      await browser.closeTab(result!.tab.id);
      expect(browser.getTabContainer(tcId)).not.toBeNull();
    });

    test('removeWindow cleans up tab and tabContainer indexes', async () => {
      const w1 = browser.createWindow(1, { withDesktops: true });
      const result = await browser.openURL('http://example.com');

      const tabId = result!.tab.id;
      const tcId = result!.tabContainer.id;

      expect(browser.getTab(tabId)).not.toBeNull();
      expect(browser.getTabContainer(tcId)).not.toBeNull();

      browser.removeWindow(w1.id);

      expect(browser.getTab(tabId)).toBeNull();
      expect(browser.getTabContainer(tcId)).toBeNull();
    });

    test('moveTab updates indexes to target window/desktop', async () => {
      browser.createWindow(1, { withDesktops: true });
      const result = await browser.openURL('http://example.com');
      expect(result).not.toBeNull();

      const tabId = result!.tab.id;

      browser.moveTab(tabId, 'desktop-2');

      const lookup = browser.getTab(tabId);
      expect(lookup).not.toBeNull();
      expect(lookup!.desktop.id).toBe(2);
    });

    test('index cleanup does not affect other windows', async () => {
      const w1 = browser.createWindow(1, { withDesktops: true });
      const result1 = await browser.openURL('http://example1.com');

      browser.createWindow(2, { withDesktops: true });
      const result2 = await browser.openURL('http://example2.com');

      const tab1Id = result1!.tab.id;
      const tab2Id = result2!.tab.id;

      browser.removeWindow(w1.id);

      expect(browser.getTab(tab1Id)).toBeNull();
      expect(browser.getTab(tab2Id)).not.toBeNull();
      expect(browser.getTab(tab2Id)!.tab.id).toBe(tab2Id);
    });
  });

  describe('closeTab', () => {
    test('regular tab stays indexed after close (markAsClosed path)', async () => {
      browser.createWindow(1, { withDesktops: true });
      const result = await browser.openURL('http://example.com');
      expect(result).not.toBeNull();

      const tabId = result!.tab.id;
      expect(browser.getTab(tabId)).not.toBeNull();

      await browser.closeTab(tabId);

      expect(browser.getTab(tabId)).not.toBeNull();
    });

    test('extension tab is permanently removed from index', async () => {
      browser.createWindow(1, { withDesktops: true });
      const result = await browser.openURL('http://example.com');
      expect(result).not.toBeNull();

      const tabId = result!.tab.id;
      vi.spyOn(result!.tab.webContents, 'getURL').mockReturnValue(
        'chrome-extension://abcdefghijklmnop/popup.html',
      );

      await browser.closeTab(tabId);

      expect(browser.getTab(tabId)).toBeNull();
    });

    test('private tab is permanently removed from index', async () => {
      browser.createWindow(1, { withDesktops: true });
      const result = await browser.openURL('http://example.com', {
        partitionId: partitions.private.id,
      });
      expect(result).not.toBeNull();

      const tabId = result!.tab.id;
      await browser.closeTab(tabId);

      expect(browser.getTab(tabId)).toBeNull();
    });

    test('closing the only extension tab also unindexes the tabContainer', async () => {
      browser.createWindow(1, { withDesktops: true });
      const result = await browser.openURL('http://example.com');
      expect(result).not.toBeNull();

      const tabId = result!.tab.id;
      const tcId = result!.tabContainer.id;
      const desktop = result!.desktop;

      vi.spyOn(result!.tab.webContents, 'getURL').mockReturnValue(
        'chrome-extension://abcdefghijklmnop/popup.html',
      );

      expect(browser.getTab(tabId)).not.toBeNull();
      expect(browser.getTabContainer(tcId)).not.toBeNull();
      expect(desktop.tabContainers.length).toBe(1);

      await browser.closeTab(tabId);

      expect(browser.getTab(tabId)).toBeNull();
      expect(browser.getTabContainer(tcId)).toBeNull();
      expect(desktop.tabContainers.length).toBe(0);
    });
  });

  describe('Browser.loadSession - parent/child hierarchy', () => {
    function writeSessionFile(data: unknown) {
      const filePath = path.join(userDataPath(), 'session.json');
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(data));
    }

    function cleanSessionFile() {
      const filePath = path.join(userDataPath(), 'session.json');
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }

    afterEach(() => {
      cleanSessionFile();
    });

    test('restores a 2-level hierarchy: parent.children contains the child, child.parent is the parent', async () => {
      const data = {
        windows: [
          {
            id: 1,
            bounds: { x: 0, y: 0, width: 800, height: 600 },
            selectedDesktopId: 1,
            sidebarCollapsed: false,
            areaMaximized: false,
            desktops: [
              {
                id: 1,
                shortName: null,
                longName: null,
                theme: 'blue',
                tabContainers: [
                  {
                    id: 1,
                    divider: false,
                    tabs: [
                      {
                        id: 10,
                        partitionId: 'default',
                        title: 'Parent',
                        customTitle: null,
                        url: 'http://parent.com',
                        favicon: null,
                        closedAt: null,
                        openTabsAsChild: false,
                      },
                    ],
                    children: [
                      {
                        id: 2,
                        divider: false,
                        tabs: [
                          {
                            id: 20,
                            partitionId: 'default',
                            title: 'Child',
                            customTitle: null,
                            url: 'http://child.com',
                            favicon: null,
                            closedAt: null,
                            openTabsAsChild: false,
                          },
                        ],
                        children: [],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      };
      writeSessionFile(data);

      await browser.loadSession();

      const desktop = browser.activeWindow!.selectedDesktop;
      const parentTc = desktop.tabContainers[0];
      expect(parentTc.id).toBe(1);
      expect(parentTc.children).toHaveLength(1);
      expect(parentTc.children[0].id).toBe(2);
      expect(parentTc.children[0].parent).toBe(parentTc);
      expect(parentTc.children[0].tabs).toHaveLength(1);
      expect(parentTc.children[0].tabs[0].id).toBe(20);
    });

    test('restores a 3-level hierarchy: root -> mid -> leaf', async () => {
      const data = {
        windows: [
          {
            id: 1,
            bounds: { x: 0, y: 0, width: 800, height: 600 },
            selectedDesktopId: 1,
            sidebarCollapsed: false,
            areaMaximized: false,
            desktops: [
              {
                id: 1,
                shortName: null,
                longName: null,
                theme: 'blue',
                tabContainers: [
                  {
                    id: 1,
                    divider: false,
                    tabs: [
                      {
                        id: 10,
                        partitionId: 'default',
                        title: 'Root',
                        customTitle: null,
                        url: 'http://root.com',
                        favicon: null,
                        closedAt: null,
                        openTabsAsChild: false,
                      },
                    ],
                    children: [
                      {
                        id: 2,
                        divider: false,
                        tabs: [
                          {
                            id: 20,
                            partitionId: 'default',
                            title: 'Mid',
                            customTitle: null,
                            url: 'http://mid.com',
                            favicon: null,
                            closedAt: null,
                            openTabsAsChild: false,
                          },
                        ],
                        children: [
                          {
                            id: 3,
                            divider: false,
                            tabs: [
                              {
                                id: 30,
                                partitionId: 'default',
                                title: 'Leaf',
                                customTitle: null,
                                url: 'http://leaf.com',
                                favicon: null,
                                closedAt: null,
                                openTabsAsChild: false,
                              },
                            ],
                            children: [],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      };
      writeSessionFile(data);

      await browser.loadSession();

      const desktop = browser.activeWindow!.selectedDesktop;
      const root = desktop.tabContainers[0];
      const mid = root.children[0];
      const leaf = mid.children[0];

      expect(root.id).toBe(1);
      expect(mid.id).toBe(2);
      expect(leaf.id).toBe(3);
      expect(mid.parent).toBe(root);
      expect(leaf.parent).toBe(mid);
      expect(leaf.children).toEqual([]);
    });

    test('restores tab state: closedAt and openTabsAsChild survive the roundtrip', async () => {
      const data = {
        windows: [
          {
            id: 1,
            bounds: { x: 0, y: 0, width: 800, height: 600 },
            selectedDesktopId: 1,
            sidebarCollapsed: false,
            areaMaximized: false,
            desktops: [
              {
                id: 1,
                shortName: null,
                longName: null,
                theme: 'blue',
                tabContainers: [
                  {
                    id: 1,
                    divider: true,
                    tabs: [
                      {
                        id: 10,
                        partitionId: 'default',
                        title: 'Open',
                        customTitle: null,
                        url: 'http://open.com',
                        favicon: null,
                        closedAt: null,
                        openTabsAsChild: true,
                      },
                      {
                        id: 11,
                        partitionId: 'default',
                        title: 'Closed',
                        customTitle: null,
                        url: 'http://closed.com',
                        favicon: null,
                        closedAt: 1700000000000,
                        openTabsAsChild: false,
                      },
                    ],
                    children: [],
                  },
                ],
              },
            ],
          },
        ],
      };
      writeSessionFile(data);

      await browser.loadSession();

      const desktop = browser.activeWindow!.selectedDesktop;
      const tc = desktop.tabContainers[0];

      expect(tc.divider).toBe(true);
      expect(tc.tabs).toHaveLength(2);

      const openTab = tc.tabs.find((t) => t.id === 10);
      expect(openTab?.isClosed).toBe(false);
      expect(openTab?.openTabsAsChild).toBe(true);

      const closedTab = tc.tabs.find((t) => t.id === 11);
      expect(closedTab?.isClosed).toBe(true);
      expect(closedTab?.closedAt).toBe(1700000000000);
    });
  });

  describe('Browser.loadSession - childrenCollapsed persistence', () => {
    function writeSessionFile(data: unknown) {
      const filePath = path.join(userDataPath(), 'session.json');
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(data));
    }

    function cleanSessionFile() {
      const filePath = path.join(userDataPath(), 'session.json');
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }

    afterEach(() => {
      cleanSessionFile();
    });

    test('restores childrenCollapsed: true on a top-level tabContainer', async () => {
      const data = {
        windows: [
          {
            id: 1,
            bounds: { x: 0, y: 0, width: 800, height: 600 },
            selectedDesktopId: 1,
            sidebarCollapsed: false,
            areaMaximized: false,
            desktops: [
              {
                id: 1,
                shortName: null,
                longName: null,
                theme: 'blue',
                tabContainers: [
                  {
                    id: 1,
                    divider: false,
                    childrenCollapsed: true,
                    tabs: [
                      {
                        id: 10,
                        partitionId: 'default',
                        title: 'Root',
                        customTitle: null,
                        url: 'http://root.com',
                        favicon: null,
                        closedAt: null,
                        openTabsAsChild: false,
                      },
                    ],
                    children: [],
                  },
                ],
              },
            ],
          },
        ],
      };
      writeSessionFile(data);

      await browser.loadSession();

      const desktop = browser.activeWindow!.selectedDesktop;
      expect(desktop.tabContainers[0].childrenCollapsed).toBe(true);
    });

    test('restores childrenCollapsed on a nested child container', async () => {
      const data = {
        windows: [
          {
            id: 1,
            bounds: { x: 0, y: 0, width: 800, height: 600 },
            selectedDesktopId: 1,
            sidebarCollapsed: false,
            areaMaximized: false,
            desktops: [
              {
                id: 1,
                shortName: null,
                longName: null,
                theme: 'blue',
                tabContainers: [
                  {
                    id: 1,
                    divider: false,
                    childrenCollapsed: false,
                    tabs: [
                      {
                        id: 10,
                        partitionId: 'default',
                        title: 'Parent',
                        customTitle: null,
                        url: 'http://parent.com',
                        favicon: null,
                        closedAt: null,
                        openTabsAsChild: false,
                      },
                    ],
                    children: [
                      {
                        id: 2,
                        divider: false,
                        childrenCollapsed: true,
                        tabs: [
                          {
                            id: 20,
                            partitionId: 'default',
                            title: 'Child',
                            customTitle: null,
                            url: 'http://child.com',
                            favicon: null,
                            closedAt: null,
                            openTabsAsChild: false,
                          },
                        ],
                        children: [],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      };
      writeSessionFile(data);

      await browser.loadSession();

      const desktop = browser.activeWindow!.selectedDesktop;
      const parentTc = desktop.tabContainers[0];
      expect(parentTc.childrenCollapsed).toBe(false);
      expect(parentTc.children[0].childrenCollapsed).toBe(true);
    });

    test('omitted childrenCollapsed in session.json defaults to false (legacy)', async () => {
      const data = {
        windows: [
          {
            id: 1,
            bounds: { x: 0, y: 0, width: 800, height: 600 },
            selectedDesktopId: 1,
            sidebarCollapsed: false,
            areaMaximized: false,
            desktops: [
              {
                id: 1,
                shortName: null,
                longName: null,
                theme: 'blue',
                tabContainers: [
                  {
                    id: 1,
                    divider: false,
                    tabs: [
                      {
                        id: 10,
                        partitionId: 'default',
                        title: 'Root',
                        customTitle: null,
                        url: 'http://root.com',
                        favicon: null,
                        closedAt: null,
                        openTabsAsChild: false,
                      },
                    ],
                    children: [],
                  },
                ],
              },
            ],
          },
        ],
      };
      writeSessionFile(data);

      await browser.loadSession();

      const desktop = browser.activeWindow!.selectedDesktop;
      expect(desktop.tabContainers[0].childrenCollapsed).toBe(false);
    });
  });

  describe('Browser.loadSession - sidebar persistence', () => {
    function writeSessionWindow(window: Record<string, unknown>) {
      const filePath = path.join(userDataPath(), 'session.json');
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(
        filePath,
        JSON.stringify({
          windows: [
            {
              id: 1,
              bounds: { x: 0, y: 0, width: 1600, height: 900 },
              selectedDesktopId: 1,
              sidebarCollapsed: false,
              areaMaximized: false,
              desktops: [
                { id: 1, shortName: null, longName: null, theme: 'blue', tabContainers: [] },
              ],
              ...window,
            },
          ],
        }),
      );
    }

    afterEach(() => {
      const filePath = path.join(userDataPath(), 'session.json');
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    });

    test('restores a collapsed sidebar', async () => {
      writeSessionWindow({ sidebarCollapsed: true });

      await browser.loadSession();

      expect(browser.activeWindow!.sidebarCollapsed).toBe(true);
    });

    test('restores an expanded sidebar', async () => {
      writeSessionWindow({ sidebarCollapsed: false });

      await browser.loadSession();

      expect(browser.activeWindow!.sidebarCollapsed).toBe(false);
    });

    test('does not restore the collapse forced by a maximized area', async () => {
      writeSessionWindow({ sidebarCollapsed: true, areaMaximized: true });

      await browser.loadSession();

      expect(browser.activeWindow!.sidebarCollapsed).toBe(false);
    });

    test('restores the preferred sidebar width', async () => {
      writeSessionWindow({ sidebarWidth: 320 });

      await browser.loadSession();

      expect(browser.activeWindow!.preferredSidebarWidth).toBe(320);
    });
  });

  describe('Browser.getBookmarksSubMenu cache', () => {
    beforeEach(() => {
      browser = new Browser();
      partitions.init();
      browser.createWindow(1, { withDesktops: true });
      browser.bookmarks.update([]);
    });

    afterEach(() => {
      browser.bookmarks.update([]);
    });

    test('repeated calls with the same window return the same cached array reference', async () => {
      const w = browser.getWindow(1)!;
      const r1 = await browser.getBookmarksSubMenu(w);
      const r2 = await browser.getBookmarksSubMenu(w);
      const r3 = await browser.getBookmarksSubMenu(w);

      expect(r1).toBe(r2);
      expect(r2).toBe(r3);
    });

    test('invalidateBookmarksMenuCache forces a rebuild (new array reference)', async () => {
      const w = browser.getWindow(1)!;

      const r1 = await browser.getBookmarksSubMenu(w);
      browser.invalidateBookmarksMenuCache();
      const r2 = await browser.getBookmarksSubMenu(w);

      expect(r1).not.toBe(r2);
    });

    test('cache survives multiple invalidate + rebuild cycles', async () => {
      const w = browser.getWindow(1)!;

      const r1 = await browser.getBookmarksSubMenu(w);
      browser.invalidateBookmarksMenuCache();
      const r2 = await browser.getBookmarksSubMenu(w);
      browser.invalidateBookmarksMenuCache();
      const r3 = await browser.getBookmarksSubMenu(w);

      expect(r1).not.toBe(r2);
      expect(r2).not.toBe(r3);
    });
  });

  // ---------------------------------------------------------------------------
  // split-tab move: 'browser:tab-did-move' event payload + side effects
  // ---------------------------------------------------------------------------
  describe('browser:tab-did-move event', () => {
    test('moveTab(split-tab) emits the event with the full (tabContainer, tab, source, source, target, target) signature', async () => {
      browser.createWindow(1, { withDesktops: true });
      const tabA = await browser.openURL('http://a.com', { selectTab: true });
      expect(tabA).not.toBeNull();
      const tabB = await browser.openURL('http://b.com', { selectTab: true });
      expect(tabB).not.toBeNull();

      const captured: unknown[][] = [];
      browser.eventsChannel.on('browser:tab-did-move', (...args: unknown[]) => {
        captured.push(args);
      });
      // Prevent the real Electron Menu.setApplicationMenu call.
      vi.spyOn(browser, 'refreshMainMenu').mockResolvedValue(undefined);

      browser.moveTab(tabA!.tab.id, 'split-tab');

      // Flush microtasks so the async event listener can run.
      await new Promise<void>((resolve) => setImmediate(resolve));

      expect(captured.length).toBe(1);
      const [tabContainer, tab, sourceWindow, sourceDesktop, targetWindow, targetDesktop] =
        captured[0];
      // The tab should now live in tabB's container (the target of the split move).
      expect(tabContainer).toBe(tabB!.tabContainer);
      expect(tab).toBe(tabA!.tab);
      // Single-window test → source and target are the same window/desktop.
      expect(sourceWindow).toBe(targetWindow);
      expect(sourceDesktop).toBe(targetDesktop);
    });

    test('moveTab(split-tab) refreshes the URL bar with { desktop, tabContainer, tab } (NOT null) for the moved tab', async () => {
      browser.createWindow(1, { withDesktops: true });
      const tabA = await browser.openURL('http://a.com', { selectTab: true });
      expect(tabA).not.toBeNull();
      const tabB = await browser.openURL('http://b.com', { selectTab: true });
      expect(tabB).not.toBeNull();

      vi.spyOn(browser, 'refreshMainMenu').mockResolvedValue(undefined);
      const refreshURLBar = vi.spyOn(browser.toRenderer, 'refreshURLBar');

      browser.moveTab(tabA!.tab.id, 'split-tab');

      // Flush microtasks so the async event listener can run.
      await new Promise<void>((resolve) => setImmediate(resolve));

      // The listener calls refreshURLBar once per window. With one window we get one call.
      expect(refreshURLBar).toHaveBeenCalledTimes(1);
      const [winArg, dataArg] = refreshURLBar.mock.calls[0]!;
      expect(winArg).toBe(browser.activeWindow);
      expect(dataArg).not.toBeNull();
      // The payload shape is { desktop, tabContainer, tab } — must NOT be null.
      expect(dataArg).toMatchObject({
        desktop: expect.anything(),
        tabContainer: expect.anything(),
        tab: expect.anything(),
      });
      // The tab in the payload is the moved tab (A), not the target tab (B).
      expect(dataArg!.tab).toBe(tabA!.tab);
    });

    test('moveTab(desktop-X) also emits the event with the new (tabContainer, tab, ...) signature (no regression)', async () => {
      browser.createWindow(1, { withDesktops: true });
      const result = await browser.openURL('http://example.com', { selectTab: true });
      expect(result).not.toBeNull();

      const captured: unknown[][] = [];
      browser.eventsChannel.on('browser:tab-did-move', (...args: unknown[]) => {
        captured.push(args);
      });
      vi.spyOn(browser, 'refreshMainMenu').mockResolvedValue(undefined);

      browser.moveTab(result!.tab.id, 'desktop-2');

      await new Promise<void>((resolve) => setImmediate(resolve));

      expect(captured.length).toBe(1);
      // Old contract emitted (tabId, sourceWin, sourceDesk, targetWin, targetDesk).
      // New contract emits (tabContainer, tab, sourceWin, sourceDesk, targetWin, targetDesk).
      // The first two arguments must now be objects (tabContainer, tab), not a number (tabId).
      const [first, second] = captured[0];
      expect(typeof first).not.toBe('number');
      expect(typeof second).not.toBe('number');
      expect(first).toBe(result!.tabContainer);
      expect(second).toBe(result!.tab);
    });
  });
});

describe('Browser.loadSession - favicons cleanup', () => {
  const sessionFilePath = () => path.join(userDataPath(), 'session.json');
  const faviconsFilePath = () => path.join(userDataPath(), 'favicons.json');
  let browser: Browser;

  const sessionTab = (id: number, url: string, closedAt: number | null) => ({
    id,
    partitionId: 'default',
    title: 'T',
    customTitle: null,
    url,
    favicon: null,
    closedAt,
    openTabsAsChild: false,
  });

  const writeSession = () => {
    fs.mkdirSync(path.dirname(sessionFilePath()), { recursive: true });
    fs.writeFileSync(
      sessionFilePath(),
      JSON.stringify({
        windows: [
          {
            id: 1,
            bounds: { x: 0, y: 0, width: 800, height: 600 },
            selectedDesktopId: 1,
            sidebarCollapsed: false,
            areaMaximized: false,
            desktops: [
              {
                id: 1,
                shortName: null,
                longName: null,
                theme: 'blue',
                tabContainers: [
                  {
                    id: 1,
                    divider: false,
                    children: [],
                    tabs: [
                      sessionTab(10, 'http://tab.com', null),
                      sessionTab(11, 'http://closed.com', Date.now()),
                    ],
                  },
                ],
              },
            ],
          },
        ],
      }),
    );
  };

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
  });

  afterEach(() => {
    for (const file of [sessionFilePath(), faviconsFilePath()]) {
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
      }
    }
    vi.restoreAllMocks();
  });

  test('cleans favicons keeping bookmarked and open tab urls and every indexed tab id', async () => {
    writeSession();
    vi.spyOn(browser.bookmarks, 'plainList', 'get').mockReturnValue([
      { id: 'b1', name: 'Bookmark', url: 'http://bm.com', path: [], folderId: null },
    ] as unknown as typeof browser.bookmarks.plainList);
    const cleanup = vi.spyOn(browser.favicons, 'cleanExpiredFavicons').mockResolvedValue(undefined);

    await browser.loadSession();
    expect(cleanup).not.toHaveBeenCalled();
    await new Promise((resolve) => setImmediate(resolve));

    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(cleanup).toHaveBeenCalledWith({
      keepUrls: ['http://bm.com', 'http://tab.com'],
      keepTabIds: expect.arrayContaining([10, 11]),
    });
    expect(cleanup.mock.calls[0][0].keepTabIds).toHaveLength(2);
  });

  test('skips the cleanup without an uncaught error when collecting urls throws', async () => {
    writeSession();
    vi.spyOn(browser.bookmarks, 'plainList', 'get').mockImplementation(() => {
      throw new Error('boom');
    });
    const cleanup = vi.spyOn(browser.favicons, 'cleanExpiredFavicons').mockResolvedValue(undefined);
    const uncaught = vi.fn();
    process.on('uncaughtException', uncaught);

    try {
      await browser.loadSession();
      await new Promise((resolve) => setImmediate(resolve));
    } finally {
      process.off('uncaughtException', uncaught);
    }

    expect(cleanup).not.toHaveBeenCalled();
    expect(uncaught).not.toHaveBeenCalled();
  });

  test('invalidates the bookmarks menu cache when a page favicon changes', async () => {
    const first = await browser.getBookmarksSubMenu(null);
    expect(await browser.getBookmarksSubMenu(null)).toBe(first);

    vi.spyOn(core, 'fetchFaviconUsingNet').mockResolvedValue('data:image/png;base64,X');
    await browser.favicons.parseFavicon(1, 'https://example.com/a.ico', 'https://example.com/');

    expect(await browser.getBookmarksSubMenu(null)).not.toBe(first);
  });
});

describe('Browser main menu refresh', () => {
  let browser: Browser;

  const refreshMenu = async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    await browser.refreshMainMenu();
  };

  beforeEach(async () => {
    browser = new Browser();
    partitions.init();
    browser.createWindow(1, { withDesktops: true });
    await browser.openURL('http://a.com', { selectTab: true });
    const install = vi.spyOn(Menu, 'setApplicationMenu');
    await refreshMenu();
    expect(install).toHaveBeenCalled();
    install.mockRestore();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('does not install the menu again when nothing changed', async () => {
    const install = vi.spyOn(Menu, 'setApplicationMenu');
    await refreshMenu();
    expect(install).not.toHaveBeenCalled();
  });

  test('installs it when the selected tab changes, even with the same labels', async () => {
    const install = vi.spyOn(Menu, 'setApplicationMenu');
    await browser.openURL('http://b.com', { selectTab: true });
    await refreshMenu();
    expect(install).toHaveBeenCalled();
  });

  test('installs it when the active window changes', async () => {
    const install = vi.spyOn(Menu, 'setApplicationMenu');
    const active = vi.spyOn(browser, 'activeWindow', 'get').mockReturnValue(null);
    await refreshMenu();
    expect(install).toHaveBeenCalledTimes(1);
    active.mockRestore();
  });

  test('installs it when a shortcut changes', async () => {
    const install = vi.spyOn(Menu, 'setApplicationMenu');
    const { shortcutsOverrides } = core.config.config;
    try {
      core.config.save({
        ...core.config.config,
        shortcutsOverrides: { newTab: 'CmdOrCtrl+Alt+N' },
      });
      await refreshMenu();
      expect(install).toHaveBeenCalledTimes(1);
    } finally {
      core.config.save({ ...core.config.config, shortcutsOverrides });
    }
  });
});
