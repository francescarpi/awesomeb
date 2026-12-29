import { Browser, Tab, Window, config, getShortcut, visitHistory } from '@/core';
import { truncate } from '@/utils';
import { MenuItemConstructorOptions, Menu, app } from 'electron';
import log from 'electron-log';
import { EIcon, getIcon } from './utils';
import { EBookmarkType, IBookmark } from '~/types';
import { INTERNAL_PROTOCOL } from '~/constants';
import { t } from '~/i18n';

const scopeLog = log.scope('MainMenu');

const MAX_HISTORY_ITEMS = 10;

export async function mainMenu(browser: Browser, showRootIcon: boolean) {
  scopeLog.info('Setting up main menu');

  return Menu.buildFromTemplate(await mainMenuTemplate(browser, showRootIcon));
}

export async function mainMenuTemplate(
  browser: Browser,
  showRootIcon: boolean,
): Promise<MenuItemConstructorOptions[]> {
  const window = browser.activeWindow;
  const desktop = window?.selectedDesktop || null;
  const tabContainer = desktop?.selectedTabContainer || null;
  const tab = tabContainer?.selectedTab || null;

  return [
    ...(process.platform === 'darwin' ? [appMenu(browser, showRootIcon, window)] : []),
    fileMenu(browser, showRootIcon, window),
    editMenu(browser, showRootIcon, window, tab),
    windowMenu(browser, showRootIcon, window),
    desktopsMenu(browser, showRootIcon, window),
    tabsMenu(browser, showRootIcon, window, tab),
    historyMenu(browser, showRootIcon, window),
    await bookmarksMenu(browser, showRootIcon, window),
    toolsMenu(browser, showRootIcon, window),
    helpMenu(browser, showRootIcon, window),
  ];
}

function appMenu(
  browser: Browser,
  showRootIcon: boolean,
  window: Window | null,
): MenuItemConstructorOptions {
  const preferences = getShortcut('preferences');
  return {
    role: 'appMenu',
    icon: showRootIcon ? getIcon(EIcon.Logo) : undefined,
    submenu: [
      {
        label: t('menu:app.about', { appName: app.getName() }),
        icon: getIcon(EIcon.Info),
        click: () => {
          if (window) {
            window.openModal('about');
          }
        },
      },
      {
        label: t('commands:checkForUpdates.name'),
        icon: getIcon(EIcon.Reload),
        enabled: !!window && !browser.appUpdater.isChecking,
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'check-for-updates');
          }
        },
      },
      { type: 'separator' },
      {
        label: preferences.label,
        accelerator: preferences.key,
        icon: getIcon(EIcon.Command),
        enabled: !!window,
        click: () => {
          if (window) {
            browser.openURL(`${INTERNAL_PROTOCOL}://settings/`, { selectTab: true });
          }
        },
      },
      { type: 'separator' },
      { role: 'services' },
      { type: 'separator' },
      { role: 'hide' },
      { role: 'hideOthers' },
      { role: 'unhide' },
      { type: 'separator' },
      { role: 'quit' },
    ],
  };
}

function fileMenu(
  browser: Browser,
  showRootIcon: boolean,
  window: Window | null,
): MenuItemConstructorOptions {
  const performCommand = getShortcut('performCommand');
  const newTab = getShortcut('newTab');
  const newWindow = getShortcut('newWindow');
  const pasteAndGo = getShortcut('pasteAndGo');
  const openRecentlyClosed = getShortcut('openRecentlyClosed');

  return {
    label: t('menu:file.label'),
    icon: showRootIcon ? getIcon(EIcon.File) : undefined,
    submenu: [
      {
        label: performCommand.label,
        accelerator: performCommand.key,
        enabled: !!window,
        icon: getIcon(EIcon.Command),
        click: () => {
          if (window) {
            window.openModal('perform-command');
          }
        },
      },
      { type: 'separator' },
      {
        label: newWindow.label,
        accelerator: newWindow.key,
        icon: getIcon(EIcon.Windows),
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'new-window', { target: 'new-window' });
          }
        },
      },
      {
        label: newTab.label,
        accelerator: newTab.key,
        icon: getIcon(EIcon.Tab),
        click: () => {
          if (window) {
            window.openModal('new-tab');
          }
        },
      },
      {
        label: pasteAndGo.label,
        enabled: !!window,
        icon: getIcon(EIcon.Open),
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'tab-new-from-clipboard');
          }
        },
      },
      {
        label: t('menu:file.openFile'),
        enabled: !!window,
        icon: getIcon(EIcon.File),
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'tab-open-file');
          }
        },
      },
      {
        label: openRecentlyClosed.label,
        accelerator: openRecentlyClosed.key,
        enabled: browser.hasAccessibleClosedTabs,
        icon: getIcon(EIcon.Open),
        click: async () => {
          const tab = browser.mostRecentlyClosedTab;
          if (window && tab) {
            await browser.performCommand(window, 'open-closed', { id: tab.tab.id });
          }
        },
      },
    ],
  };
}

function editMenu(
  browser: Browser,
  showRootIcon: boolean,
  window: Window | null,
  tab: Tab | null,
): MenuItemConstructorOptions {
  const copyUrl = getShortcut('copyUrl');
  const editUrl = getShortcut('editUrl');
  const findInPage = getShortcut('findInPage');

  return {
    label: t('menu:edit.label'),
    icon: showRootIcon ? getIcon(EIcon.Edit) : undefined,
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'pasteAndMatchStyle' },
      { role: 'delete' },
      { role: 'selectAll' },
      { type: 'separator' },
      {
        label: copyUrl.label,
        accelerator: copyUrl.key,
        icon: getIcon(EIcon.Copy),
        enabled: Boolean(tab),
        click: async () => {
          if (window && tab) {
            await browser.performCommand(window, 'copy-url');
          }
        },
      },
      {
        label: editUrl.label,
        accelerator: editUrl.key,
        icon: getIcon(EIcon.Edit),
        enabled: Boolean(tab),
        click: () => {
          if (window && tab) {
            window.openModal('edit-url');
          }
        },
      },
      { type: 'separator' },
      {
        label: findInPage.label,
        accelerator: findInPage.key,
        icon: getIcon(EIcon.Search),
        enabled: Boolean(tab),
        click: async () => {
          if (window && tab) {
            await browser.performCommand(window, 'find-in-page');
          }
        },
      },
    ],
  };
}

function windowMenu(
  browser: Browser,
  showRootIcon: boolean,
  window: Window | null,
): MenuItemConstructorOptions {
  const toggleSidebar = getShortcut('toggleSidebar');
  const toggleMaximizeArea = getShortcut('toggleMaximizeArea');

  return {
    label: t('menu:window.label'),
    icon: showRootIcon ? getIcon(EIcon.Windows) : undefined,
    submenu: [
      {
        label: toggleSidebar.label,
        accelerator: toggleSidebar.key,
        enabled: !!window && !window.areaMaximized,
        icon: getIcon(EIcon.Sidebar),
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'toggle-sidebar');
          }
        },
      },
      {
        label: toggleMaximizeArea.label,
        accelerator: toggleMaximizeArea.key,
        enabled: !!window,
        icon: getIcon(EIcon.Maximize),
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'toggle-maximize-area');
          }
        },
      },
    ],
  };
}

function desktopsMenu(
  browser: Browser,
  showRootIcon: boolean,
  window: Window | null,
): MenuItemConstructorOptions {
  const findDesktop = getShortcut('findDesktop');
  const previousDesktop = getShortcut('previousDesktop');
  const nextDesktop = getShortcut('nextDesktop');

  const totalDesktops = window?.desktops.length || 0;
  const desktopItems: MenuItemConstructorOptions[] = [];

  const desktopShortcuts = [
    'selectDesktop1',
    'selectDesktop2',
    'selectDesktop3',
    'selectDesktop4',
    'selectDesktop5',
    'selectDesktop6',
    'selectDesktop7',
    'selectDesktop8',
    'selectDesktop9',
  ];

  for (let i = 1; i <= 9; i++) {
    const shortcut = getShortcut(desktopShortcuts[i - 1]);
    desktopItems.push({
      label: shortcut.label,
      accelerator: shortcut.key,
      enabled: i <= totalDesktops,
      click: async () => {
        if (window) {
          await browser.performCommand(window, 'select-desktop', { desktopId: i });
        }
      },
    });
  }

  return {
    label: t('menu:desktops.label'),
    icon: showRootIcon ? getIcon(EIcon.Desktop) : undefined,
    submenu: [
      {
        label: findDesktop.label,
        accelerator: findDesktop.key,
        enabled: !!window,
        icon: getIcon(EIcon.Desktop),
        click: () => {
          if (window) {
            window.openModal('select-desktop');
          }
        },
      },
      { type: 'separator' },
      ...desktopItems,
      { type: 'separator' },
      {
        label: previousDesktop.label,
        accelerator: previousDesktop.key,
        enabled: !!window,
        icon: getIcon(EIcon.Previous),
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'previous-desktop');
          }
        },
      },
      {
        label: nextDesktop.label,
        accelerator: nextDesktop.key,
        enabled: !!window,
        icon: getIcon(EIcon.Next),
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'next-desktop');
          }
        },
      },
    ],
  };
}

function tabsMenu(
  browser: Browser,
  showRootIcon: boolean,
  window: Window | null,
  tab: Tab | null,
): MenuItemConstructorOptions {
  const findTab = getShortcut('findTab');
  const previousTab = getShortcut('previousTab');
  const nextTab = getShortcut('nextTab');
  const selectTabAttention = getShortcut('selectTabAttention');
  const tabSwitcher = getShortcut('tabSwitcher');
  const previousVisited = getShortcut('previousVisited');
  const tabMarks = getShortcut('tabMarks');
  const moveTabUp = getShortcut('moveTabUp');
  const moveTabDown = getShortcut('moveTabDown');
  const suspendTab = getShortcut('suspendTab');
  const closeTab = getShortcut('closeTab');
  const reloadTab = getShortcut('reloadTab');
  const goBack = getShortcut('goBack');
  const goForward = getShortcut('goForward');
  const zoomIn = getShortcut('zoomIn');
  const zoomOut = getShortcut('zoomOut');
  const zoomReset = getShortcut('zoomReset');

  const tabs: MenuItemConstructorOptions[] = [];
  const totalContainers = window?.selectedDesktop?.tabContainers.length || 0;

  const tabShortcuts = [
    'selectTab1',
    'selectTab2',
    'selectTab3',
    'selectTab4',
    'selectTab5',
    'selectTab6',
    'selectTab7',
    'selectTab8',
    'selectTab9',
  ];

  for (let i = 1; i <= 9; i++) {
    const shortcut = getShortcut(tabShortcuts[i - 1]);
    tabs.push({
      label: shortcut.label,
      enabled: i <= totalContainers,
      accelerator: shortcut.key,
      click: () => {
        if (window) {
          browser.performCommand(window, 'select-tabcontainer-by-index', { index: i });
        }
      },
    });
  }

  return {
    label: t('menu:tabs.label'),
    icon: showRootIcon ? getIcon(EIcon.Tab) : undefined,
    submenu: [
      {
        label: findTab.label,
        accelerator: findTab.key,
        enabled: !!window,
        icon: getIcon(EIcon.Tab),
        click: () => {
          if (window) {
            window.openModal('select-tab');
          }
        },
      },
      { type: 'separator' },
      ...tabs,
      { type: 'separator' },
      {
        label: previousTab.label,
        accelerator: previousTab.key,
        enabled: !!window,
        icon: getIcon(EIcon.Previous),
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'previous-tab');
          }
        },
      },
      {
        label: nextTab.label,
        accelerator: nextTab.key,
        enabled: !!window,
        icon: getIcon(EIcon.Next),
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'next-tab');
          }
        },
      },
      {
        label: selectTabAttention.label,
        accelerator: selectTabAttention.key,
        icon: getIcon(EIcon.Notification),
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'select-first-tab-require-attention');
          }
        },
      },
      {
        label: tabSwitcher.label,
        accelerator: tabSwitcher.key,
        icon: getIcon(EIcon.Tab),
        click: async () => {
          if (window && !window.isTabSwitcherVisible) {
            window.showTabSwitcher();
          }
        },
      },
      {
        label: previousVisited.label,
        accelerator: previousVisited.key,
        icon: getIcon(EIcon.PreviousVisited),
        click: async () => {
          if (window && !window.isTabSwitcherVisible) {
            await browser.performCommand(window, 'previous-visited-tab');
          }
        },
      },
      {
        label: tabMarks.label,
        accelerator: tabMarks.key,
        icon: getIcon(EIcon.Bookmarks),
        click: async () => {
          if (window && !window.isTabMarksVisible) {
            window.showTabMarks();
          }
        },
      },
      { type: 'separator' },
      {
        label: moveTabUp.label,
        accelerator: moveTabUp.key,
        icon: getIcon(EIcon.Up),
        click: async () => {
          if (window && tab) {
            await browser.performCommand(window, 'move-tab-container-up');
          }
        },
        enabled: !!tab,
      },
      {
        label: moveTabDown.label,
        accelerator: moveTabDown.key,
        icon: getIcon(EIcon.Down),
        click: async () => {
          if (window && tab) {
            await browser.performCommand(window, 'move-tab-container-down');
          }
        },
        enabled: !!tab,
      },
      { type: 'separator' },
      {
        label: suspendTab.label,
        accelerator: suspendTab.key,
        enabled: tab !== null && !tab?.suspended,
        icon: getIcon(EIcon.Suspend),
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'suspend-tab');
          }
        },
      },
      {
        label: closeTab.label,
        accelerator: closeTab.key,
        enabled: tab !== null,
        icon: getIcon(EIcon.Close),
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'close-tab');
          }
        },
      },
      { type: 'separator' },
      {
        label: reloadTab.label,
        accelerator: reloadTab.key,
        enabled: !!tab && !tab?.suspended,
        icon: getIcon(EIcon.Reload),
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'reload-tab');
          }
        },
      },
      {
        label: goBack.label,
        enabled: !!tab && !tab.loading && !tab.suspended && tab.canGoBack,
        accelerator: goBack.key,
        icon: getIcon(EIcon.Back),
        click: () => {
          if (window && tab) {
            browser.performCommand(window, 'go-back', { tabId: tab.id });
          }
        },
      },
      {
        label: goForward.label,
        enabled: !!tab && !tab.loading && !tab.suspended && tab.canGoForward,
        accelerator: goForward.key,
        icon: getIcon(EIcon.Forward),
        click: () => {
          if (window && tab) {
            browser.performCommand(window, 'go-forward', { tabId: tab.id });
          }
        },
      },
      {
        label: t('menu:tabs.closeTabPreview'),
        visible: false,
        accelerator: 'Escape',
        enabled: !!tab && !!tab.tabPreview,
        click: () => {
          if (window && tab && tab.tabPreview) {
            browser.performCommand(window, 'close-tab-preview');
          }
        },
      },
      {
        label: t('menu:tabs.acceptTabPreview'),
        visible: false,
        accelerator: 'Enter',
        enabled: !!tab && !!tab.tabPreview,
        click: () => {
          if (window && tab && tab.tabPreview) {
            browser.performCommand(window, 'accept-tab-preview');
          }
        },
      },
      { type: 'separator' },
      {
        label: zoomIn.label,
        enabled: !!tab,
        accelerator: zoomIn.key,
        click: () => {
          if (tab && window) {
            browser.performCommand(window, 'zoom-in');
          }
        },
      },
      {
        label: zoomOut.label,
        enabled: !!tab,
        accelerator: zoomOut.key,
        click: () => {
          if (tab && window) {
            browser.performCommand(window, 'zoom-out');
          }
        },
      },
      {
        label: `${zoomReset.label}${tab && tab.getZoomFactor() !== 1 ? ` (${(tab.getZoomFactor() * 100).toFixed(0)}%)` : ''}`,
        enabled: !!tab && tab.getZoomFactor() !== 1,
        accelerator: zoomReset.key,
        click: () => {
          if (tab && window) {
            browser.performCommand(window, 'zoom-reset');
          }
        },
      },
    ],
  };
}

function pageLabel(text: string): string {
  return truncate(text.replace(/\s+/g, ' ').trim()).replaceAll('&', '&&');
}

function historyMenu(
  browser: Browser,
  showRootIcon: boolean,
  window: Window | null,
): MenuItemConstructorOptions {
  const openHistory = getShortcut('openHistory');
  const closedTabs = browser.recentlyClosedTabs.slice(0, MAX_HISTORY_ITEMS);
  const canOpenHistory = !!window && window.isCommandAllowed('manage-history');
  const recentPages = canOpenHistory ? browser.getHistoryMenuItems() : [];

  return {
    label: t('menu:history.label'),
    icon: showRootIcon ? getIcon(EIcon.History) : undefined,
    submenu: [
      {
        label: openHistory.label,
        accelerator: openHistory.key,
        icon: getIcon(EIcon.History),
        enabled: canOpenHistory,
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'manage-history');
          }
        },
      },
      {
        label: t('menu:history.recentlyClosed'),
        icon: getIcon(EIcon.Tab),
        enabled: !!window && closedTabs.length > 0,
        submenu: closedTabs.map(({ tab }) => ({
          id: `closed-tab-${tab.id}`,
          label: pageLabel(tab.title),
          icon: browser.favicons.getFaviconByUrl(tab.url ?? ''),
          click: async () => {
            if (window) {
              await browser.performCommand(window, 'open-closed', { id: tab.id });
            }
          },
        })),
      },
      ...(recentPages.length > 0 ? [{ type: 'separator' as const }, ...recentPages] : []),
    ],
  };
}

export function recentHistoryItems(browser: Browser): MenuItemConstructorOptions[] {
  return visitHistory
    .getAll()
    .slice(0, MAX_HISTORY_ITEMS)
    .map(({ url, title }) => ({
      id: `history-${url}`,
      label: pageLabel(title || url),
      icon: browser.favicons.getFaviconByUrl(url),
      click: () => {
        browser.openURL(url, { selectTab: true });
      },
    }));
}

async function bookmarksMenu(
  browser: Browser,
  showRootIcon: boolean,
  window: Window | null,
): Promise<MenuItemConstructorOptions> {
  const openBookmark = getShortcut('openBookmark');
  const toggleBookmarksBar = getShortcut('toggleBookmarksBar');

  return {
    label: t('menu:bookmarks.label'),
    icon: showRootIcon ? getIcon(EIcon.Bookmarks) : undefined,
    submenu: [
      {
        label: t('menu:bookmarks.manage'),
        icon: getIcon(EIcon.Bookmarks),
        enabled: !!window,
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'manage-bookmarks', {});
          }
        },
      },
      {
        label: openBookmark.label,
        accelerator: openBookmark.key,
        icon: getIcon(EIcon.Open),
        click: () => {
          if (window) {
            window.openModal('open-bookmark');
          }
        },
      },
      {
        label: toggleBookmarksBar.label,
        accelerator: toggleBookmarksBar.key,
        type: 'checkbox',
        checked: config.getProperty('bookmarksBarVisible'),
        click: () => browser.toggleBookmarksBar(),
      },
      { type: 'separator' },
      ...(await browser.getBookmarksSubMenu(window)),
    ],
  };
}

function toolsMenu(
  browser: Browser,
  showRootIcon: boolean,
  window: Window | null,
): MenuItemConstructorOptions {
  return {
    label: t('menu:tools.label'),
    icon: showRootIcon ? getIcon(EIcon.Command) : undefined,
    submenu: [
      {
        label: t('menu:tools.extensions'),
        icon: getIcon(EIcon.Extension),
        enabled: !!window,
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'manage-extensions');
          }
        },
      },
    ],
  };
}

function helpMenu(
  browser: Browser,
  showRootIcon: boolean,
  window: Window | null,
): MenuItemConstructorOptions {
  return {
    role: 'help',
    label: t('menu:help.label'),
    icon: showRootIcon ? getIcon(EIcon.Info) : undefined,
    submenu: [
      {
        label: t('menu:help.documentation'),
        icon: getIcon(EIcon.Open),
        enabled: !!window,
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'open-documentation');
          }
        },
      },
      {
        label: t('menu:help.changelog'),
        icon: getIcon(EIcon.Notification),
        enabled: !!window,
        click: async () => {
          if (window) {
            await browser.performCommand(window, 'open-changelog');
          }
        },
      },
    ],
  };
}

export async function bookmarkSubMenu(
  browser: Browser,
  window: Window | null,
  bookmarks: IBookmark[],
): Promise<MenuItemConstructorOptions[]> {
  return await Promise.all(
    bookmarks.map(async (bookmark) => {
      if (bookmark.type === EBookmarkType.Url) {
        const icon = browser.favicons.getFaviconByUrl(bookmark.url);
        return {
          id: `bookmark-${bookmark.id}-${bookmark.url}`,
          label: truncate(bookmark.title),
          icon,
          click: () => {
            browser.openURL(bookmark.url, { selectTab: true });
          },
        };
      }

      return {
        label: truncate(bookmark.title),
        submenu: await bookmarkSubMenu(browser, window, bookmark.children),
        icon: getIcon(EIcon.Folder),
      };
    }),
  );
}
