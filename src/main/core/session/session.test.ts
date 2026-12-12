import { expect, test, describe, beforeEach, afterEach } from 'vitest';
import { Browser, Session, partitions } from '@/core';
import { ZodError } from 'zod';
import { userDataPath } from '@/paths';
import fs from 'fs';
import path from 'path';

// Helper to get the session file path (must match electron-store's naming)
function getSessionFilePath() {
  return path.join(userDataPath(), 'session.json');
}

// Helper to clean up session file between tests
function cleanSessionFile() {
  const filePath = getSessionFilePath();
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

describe('Session', () => {
  let browser: Browser;

  beforeEach(() => {
    cleanSessionFile();
    browser = new Browser();
    partitions.init();
    const window = browser.createWindow(1);
    window.createDefaultDesktops();
  });

  afterEach(() => {
    cleanSessionFile();
  });

  test('session data structure should match expected format', () => {
    const session = new Session(browser);

    expect(session.sessionToStore()).toEqual([
      {
        id: 1,
        bounds: {
          height: 600,
          width: 800,
          x: 0,
          y: 0,
        },
        desktops: [
          {
            id: 1,
            shortName: null,
            longName: null,
            protection: null,
            tabContainers: [],
            theme: 'blue',
          },
          {
            id: 2,
            shortName: null,
            longName: null,
            protection: null,
            tabContainers: [],
            theme: 'blue',
          },
          {
            id: 3,
            shortName: null,
            longName: null,
            protection: null,
            tabContainers: [],
            theme: 'blue',
          },
          {
            id: 4,
            shortName: null,
            longName: null,
            protection: null,
            tabContainers: [],
            theme: 'blue',
          },
          {
            id: 5,
            shortName: null,
            longName: null,
            protection: null,
            tabContainers: [],
            theme: 'blue',
          },
        ],
        selectedDesktopId: 1,
        sidebarCollapsed: false,
        sidebarWidth: 255,
      },
    ]);
  });

  test('does not persist the maximized area nor the collapse it forces', () => {
    const window = browser.getWindow(1)!;
    window.toggleMaximizeArea(window);

    const [stored] = new Session(browser).sessionToStore();

    expect(stored).not.toHaveProperty('areaMaximized');
    expect(stored.sidebarCollapsed).toBe(false);
  });

  test('persists a collapsed sidebar', () => {
    const window = browser.getWindow(1)!;
    window.toggleSidebar(window);

    const [stored] = new Session(browser).sessionToStore();

    expect(stored.sidebarCollapsed).toBe(true);
  });

  test('constructor succeeds with valid defaults', () => {
    const session = new Session(browser);
    expect(session).toBeDefined();
    expect(session.windows).toEqual([]);
  });

  test('constructor with corrupted disk falls back to defaults', () => {
    const filePath = getSessionFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        windows: 'not-an-array',
      }),
    );

    const session = new Session(browser);
    expect(session).toBeDefined();
    expect(session.windows).toEqual([]);
  });

  test('sessionToStore() validates on read', () => {
    const mockBrowser = {
      get windows() {
        return [
          {
            id: 'invalid-id',
            bounds: { x: 0, y: 0, width: 800, height: 600 },
            selectedDesktop: { id: 1 },
            sidebarCollapsed: false,
            areaMaximized: false,
            desktops: [],
          },
        ];
      },
    } as unknown as Browser;

    const session = new Session(mockBrowser);
    expect(() => session.sessionToStore()).toThrow(ZodError);
  });

  test('save() validates before persisting', async () => {
    const mockBrowser = {
      get windows() {
        return [
          {
            id: 'invalid-id',
            bounds: { x: 0, y: 0, width: 800, height: 600 },
            selectedDesktop: { id: 1 },
            sidebarCollapsed: false,
            areaMaximized: false,
            desktops: [],
          },
        ];
      },
    } as unknown as Browser;

    const session = new Session(mockBrowser);
    await expect(session.save()).rejects.toThrow(ZodError);
  });

  test('empty windows array is valid', () => {
    const session = new Session(browser);
    // After construction with a real browser, the store defaults are empty
    expect(session.windows).toEqual([]);
  });

  describe('openTabsAsChild persistence', () => {
    test('round-trips true through save and reload', async () => {
      const result = await browser.openURL('http://example.com');
      result!.tab.setOpenTabsAsChild(true);

      const session = new Session(browser);
      await session.save();

      const persisted = JSON.parse(fs.readFileSync(getSessionFilePath(), 'utf-8'));
      const tab = persisted.windows[0].desktops[0].tabContainers[0].tabs[0];
      expect(tab.openTabsAsChild).toBe(true);
    });

    test('defaults to false when the field is missing in session.json (legacy)', () => {
      const filePath = getSessionFilePath();
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(
        filePath,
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
                      tabs: [
                        {
                          id: 1,
                          partitionId: 'default',
                          title: null,
                          customTitle: null,
                          url: 'http://example.com',
                          closedAt: null,
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        }),
      );

      const session = new Session(browser);

      expect(session.windows[0].desktops[0].tabContainers[0].tabs[0].openTabsAsChild).toBe(false);
    });
  });

  describe('emoji persistence', () => {
    test('round-trips the emoji through save and reload', async () => {
      const result = await browser.openURL('http://example.com');
      result!.tab.setEmoji('😀');

      const session = new Session(browser);
      await session.save();

      const persisted = JSON.parse(fs.readFileSync(getSessionFilePath(), 'utf-8'));
      const tab = persisted.windows[0].desktops[0].tabContainers[0].tabs[0];
      expect(tab.emoji).toBe('😀');
    });

    test('sessionToStore emits the emoji of the tab', async () => {
      const result = await browser.openURL('http://example.com');
      result!.tab.setEmoji('🚀');

      const session = new Session(browser);
      const data = session.sessionToStore();
      const tab = data[0].desktops[0].tabContainers[0].tabs[0];

      expect(tab.emoji).toBe('🚀');
    });

    test('emits a null emoji when the tab has none', async () => {
      await browser.openURL('http://example.com');

      const session = new Session(browser);
      const data = session.sessionToStore();
      const tab = data[0].desktops[0].tabContainers[0].tabs[0];

      expect(tab.emoji).toBeNull();
    });

    test('is missing when the field is not in session.json (legacy)', () => {
      const filePath = getSessionFilePath();
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(
        filePath,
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
                      tabs: [
                        {
                          id: 1,
                          partitionId: 'default',
                          title: null,
                          customTitle: null,
                          url: 'http://example.com',
                          closedAt: null,
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        }),
      );

      const session = new Session(browser);

      expect(session.windows[0].desktops[0].tabContainers[0].tabs[0].emoji).toBeUndefined();
    });
  });

  describe('childrenCollapsed persistence', () => {
    test('round-trips true through save and reload', async () => {
      const result = await browser.openURL('http://example.com');
      result!.tabContainer.toggleChildrenCollapsed();

      const session = new Session(browser);
      await session.save();

      const persisted = JSON.parse(fs.readFileSync(getSessionFilePath(), 'utf-8'));
      const tc = persisted.windows[0].desktops[0].tabContainers[0];
      expect(tc.childrenCollapsed).toBe(true);
    });

    test('sessionToStore emits childrenCollapsed: false by default', async () => {
      await browser.openURL('http://example.com');

      const session = new Session(browser);
      const data = session.sessionToStore();
      const tc = data[0].desktops[0].tabContainers[0];

      expect(tc.childrenCollapsed).toBe(false);
    });

    test('persists childrenCollapsed on nested containers', async () => {
      const parent = await browser.openURL('http://parent.com');
      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
      });
      child!.tabContainer.toggleChildrenCollapsed();

      const session = new Session(browser);
      const data = session.sessionToStore();
      const childTc = data[0].desktops[0].tabContainers[0].children[0];

      expect(childTc.childrenCollapsed).toBe(true);
    });

    test('defaults to false when the field is missing in session.json (legacy)', () => {
      const filePath = getSessionFilePath();
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(
        filePath,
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
                      tabs: [
                        {
                          id: 1,
                          partitionId: 'default',
                          title: null,
                          customTitle: null,
                          url: 'http://example.com',
                          closedAt: null,
                          openTabsAsChild: false,
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        }),
      );

      const session = new Session(browser);

      expect(session.windows[0].desktops[0].tabContainers[0].childrenCollapsed).toBe(false);
    });
  });

  describe('legacy "name" field migration', () => {
    function writeLegacySessionFile(desktops: unknown[]) {
      const filePath = getSessionFilePath();
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const legacyData = {
        windows: [
          {
            id: 1,
            bounds: { x: 0, y: 0, width: 800, height: 600 },
            selectedDesktopId: 1,
            sidebarCollapsed: false,
            areaMaximized: false,
            desktops,
          },
        ],
      };
      fs.writeFileSync(filePath, JSON.stringify(legacyData));
    }

    test('migrates legacy "name" to both shortName and longName on load', () => {
      writeLegacySessionFile([
        {
          id: 1,
          name: 'Work',
          theme: 'blue',
          tabContainers: [],
        },
        {
          id: 2,
          name: 'Personal',
          theme: 'purple',
          tabContainers: [],
        },
      ]);

      const session = new Session(browser);

      expect(session.windows[0].desktops[0]).toEqual({
        id: 1,
        shortName: 'Work',
        longName: 'Work',
        protection: null,
        theme: 'blue',
        tabContainers: [],
      });
      expect(session.windows[0].desktops[1]).toEqual({
        id: 2,
        shortName: 'Personal',
        longName: 'Personal',
        protection: null,
        theme: 'purple',
        tabContainers: [],
      });
    });

    test('migrates legacy "name: null" to both fields null', () => {
      writeLegacySessionFile([
        {
          id: 1,
          name: null,
          theme: 'blue',
          tabContainers: [],
        },
      ]);

      const session = new Session(browser);

      expect(session.windows[0].desktops[0].shortName).toBeNull();
      expect(session.windows[0].desktops[0].longName).toBeNull();
    });

    test('loads new shortName/longName fields as-is (no legacy name)', () => {
      writeLegacySessionFile([
        {
          id: 1,
          shortName: 'W',
          longName: 'Work Space',
          theme: 'blue',
          tabContainers: [],
        },
      ]);

      const session = new Session(browser);

      expect(session.windows[0].desktops[0].shortName).toBe('W');
      expect(session.windows[0].desktops[0].longName).toBe('Work Space');
    });

    test('handles mixed legacy and new fields in same session', () => {
      writeLegacySessionFile([
        {
          id: 1,
          name: 'Legacy',
          theme: 'blue',
          tabContainers: [],
        },
        {
          id: 2,
          shortName: 'W',
          longName: 'New Desktop',
          theme: 'purple',
          tabContainers: [],
        },
      ]);

      const session = new Session(browser);

      expect(session.windows[0].desktops[0].shortName).toBe('Legacy');
      expect(session.windows[0].desktops[0].longName).toBe('Legacy');
      expect(session.windows[0].desktops[1].shortName).toBe('W');
      expect(session.windows[0].desktops[1].longName).toBe('New Desktop');
    });

    test('save() output uses the new field names (no legacy "name" key)', async () => {
      const session = new Session(browser);
      await session.save();

      const persisted = JSON.parse(fs.readFileSync(getSessionFilePath(), 'utf-8'));
      const desktop = persisted.windows[0].desktops[0];
      expect(desktop).toHaveProperty('shortName');
      expect(desktop).toHaveProperty('longName');
      expect(desktop).not.toHaveProperty('name');
    });

    test('sessionToStore() keeps the protection hash, not the password', () => {
      browser.windows[0].getDesktop(2)!.setPassword('s3cret');

      const session = new Session(browser);
      const desktops = session.sessionToStore()[0].desktops;

      expect(desktops[0].protection).toBeNull();
      expect(desktops[1].protection).toEqual({
        hash: expect.any(String),
        salt: expect.any(String),
      });
      expect(JSON.stringify(desktops)).not.toContain('s3cret');
    });

    test('loads a desktop without protection field as unprotected', () => {
      writeLegacySessionFile([{ id: 1, theme: 'blue', tabContainers: [] }]);

      const session = new Session(browser);

      expect(session.windows[0].desktops[0].protection).toBeNull();
    });

    test('save() persists shortName/longName values to disk', async () => {
      const session = new Session(browser);
      browser.activeWindow!.getDesktop(1)!.setName('W', 'Work Space');
      await session.save();

      const persisted = JSON.parse(fs.readFileSync(getSessionFilePath(), 'utf-8'));
      const desktop = persisted.windows[0].desktops[0];
      expect(desktop.shortName).toBe('W');
      expect(desktop.longName).toBe('Work Space');
    });
  });

  describe('parent/child hierarchy persistence', () => {
    test('sessionToStore: 2-level hierarchy persists children nested under parent', async () => {
      const parent = await browser.openURL('http://parent.com');
      await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
      });

      const session = new Session(browser);
      const data = session.sessionToStore();
      const rootTc = data[0].desktops[0].tabContainers[0];

      expect(rootTc.id).toBe(parent!.tabContainer.id);
      expect(rootTc.children).toHaveLength(1);
      expect(rootTc.children[0].id).toBeGreaterThan(rootTc.id);
      expect(rootTc.children[0].tabs).toHaveLength(1);
    });

    test('sessionToStore: 3-level hierarchy persists the full chain', async () => {
      const root = await browser.openURL('http://root.com');
      const mid = await browser.openURL('http://mid.com', {
        parentTabContainer: root!.tabContainer,
      });
      await browser.openURL('http://leaf.com', {
        parentTabContainer: mid!.tabContainer,
      });

      const session = new Session(browser);
      const data = session.sessionToStore();
      const rootTc = data[0].desktops[0].tabContainers[0];

      expect(rootTc.children).toHaveLength(1);
      expect(rootTc.children[0].children).toHaveLength(1);
      expect(rootTc.children[0].children[0].children).toEqual([]);
    });

    test('sessionToStore: child with only private tabs is dropped from the persisted tree', async () => {
      const parent = await browser.openURL('http://parent.com');
      const privateChild = await browser.openURL('http://private.com', {
        parentTabContainer: parent!.tabContainer,
        partitionId: partitions.private.id,
      });
      expect(privateChild!.tab.partition.private).toBe(true);

      const session = new Session(browser);
      const data = session.sessionToStore();
      const rootTc = data[0].desktops[0].tabContainers[0];

      expect(rootTc.children).toEqual([]);
    });

    test('sessionToStore: top-level with no own tabs but a child with tabs IS persisted', async () => {
      const parent = await browser.openURL('http://parent.com', { selectTab: true });
      await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
      });

      const session = new Session(browser);
      const data = session.sessionToStore();
      const rootTc = data[0].desktops[0].tabContainers[0];

      expect(rootTc.id).toBe(parent!.tabContainer.id);
      expect(rootTc.children).toHaveLength(1);
    });

    test('sessionToStore: soft-closed child (all tabs closed) IS persisted', async () => {
      const parent = await browser.openURL('http://parent.com');
      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
      });
      await browser.closeTab(child!.tab.id);
      expect(child!.tabContainer.isClosed).toBe(true);

      const session = new Session(browser);
      const data = session.sessionToStore();
      const rootTc = data[0].desktops[0].tabContainers[0];

      expect(rootTc.children).toHaveLength(1);
      expect(rootTc.children[0].tabs).toHaveLength(1);
      expect(rootTc.children[0].tabs[0].closedAt).not.toBeNull();
    });

    test('save + reload: roundtrip restores the hierarchy on disk', async () => {
      const parent = await browser.openURL('http://parent.com');
      const child = await browser.openURL('http://child.com', {
        parentTabContainer: parent!.tabContainer,
      });

      const session = new Session(browser);
      await session.save();

      const persisted = JSON.parse(fs.readFileSync(getSessionFilePath(), 'utf-8'));
      const rootTc = persisted.windows[0].desktops[0].tabContainers[0];

      expect(rootTc.id).toBe(parent!.tabContainer.id);
      expect(rootTc.children).toHaveLength(1);
      expect(rootTc.children[0].id).toBe(child!.tabContainer.id);
    });
  });
});
