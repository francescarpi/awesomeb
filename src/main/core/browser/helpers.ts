import type { TSearchEngineCode, ITarget, TPartitionId, TTabContainerId } from '~/types';
import {
  config,
  Browser,
  TabContainer,
  Partition,
  getNextPreviousBounds,
  partitions,
  Window,
} from '@/core';
import {
  HandlerDetails,
  WindowOpenHandlerResponse,
  Notification,
  type WebContents,
  app,
  type Session,
} from 'electron';
import log from 'electron-log';
import { MAX_SPLIT_TABS } from '~/constants';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const scopeLog = log.scope('BrowserHelper');

/** How often the periodic closed-tabs retention purge runs (1 hour). */
export const CLOSED_TABS_PURGE_INTERVAL_MS = 3_600_000;

export function parseQuery(query: string, searchEngineCode?: TSearchEngineCode): string | null {
  const { valid, url } = isValidUrl(query);
  let parsedURL: string = url;

  if (!valid) {
    const engines = config.getProperty('searchEngines');
    const engine = searchEngineCode
      ? engines.find((se) => se.code === searchEngineCode)
      : config.defaultSearchEngine;

    if (!engine) {
      return null;
    }

    parsedURL = engine.url.replace('{query}', encodeURIComponent(query.trim()));
  }

  return parsedURL;
}

export function isValidUrl(url: string): { valid: boolean; url: string } {
  if (!url) {
    return { valid: false, url };
  }

  if (url.startsWith('localhost') || url.startsWith('127.0.0.1')) {
    url = `http://${url}`;
  }

  // If url does not start with http or https, we are going to add it, but only if seems to be a real url.
  // It means, the url ends with .com, .net, .org, etc.
  if (
    !url.startsWith('http://') &&
    !url.startsWith('https://') &&
    url.match(/^[a-zA-Z0-9][a-zA-Z0-9.-]*\.[a-zA-Z]{2,}$/)
  ) {
    url = `https://${url}`;
  }

  try {
    const parsedUrl = new URL(url);
    return { valid: true, url: parsedUrl.toString() };
  } catch {
    return { valid: false, url };
  }
}

export function filePathToURL(filePath: string): string | null {
  if (!filePath || filePath.trim() === '') {
    return null;
  }

  return pathToFileURL(filePath.trim()).toString();
}

function computeJustAfterId(
  targetId: string | undefined,
  selectedTabContainerId: TTabContainerId | undefined,
): TTabContainerId | undefined {
  if (targetId === 'after-current') {
    return selectedTabContainerId;
  }
  return undefined;
}

export function parseTarget(
  browser: Browser,
  props?: {
    targetId?: string;
    partitionId?: TPartitionId;
    tabContainer?: TabContainer;
    parentTabContainer?: TabContainer;
    activeTabContainerId?: TTabContainerId;
    window?: Window;
  },
): ITarget | null {
  const targetId = props?.targetId || 'current-desktop-window';
  const partitionId = props?.partitionId;

  let window = props?.window ?? browser.lastActiveWindow;
  if (!window) {
    scopeLog.error('No active window found for targetId "current-desktop-window"');
    return null;
  }

  if (targetId.startsWith('window-')) {
    const targetWindowId = Number(targetId.replace('window-', ''));
    const targetWindow = browser.getWindow(targetWindowId);
    if (!targetWindow) {
      return null;
    }
    window = targetWindow;
  }

  window = createWindowByTarget(browser, window, targetId);

  let desktop = window.selectedDesktop;
  if (targetId.startsWith('desktop-')) {
    const desktopId = Number(targetId.replace('desktop-', ''));
    const targetDesktop = window.getDesktop(desktopId);
    if (!targetDesktop) {
      scopeLog.error(
        `No desktop found with id ${desktopId} in window ${window.id} for targetId "${targetId}"`,
      );
      return null;
    }
    desktop = targetDesktop;
  } else if (
    window.isDesktopLocked(desktop) &&
    !props?.tabContainer &&
    !props?.parentTabContainer
  ) {
    desktop = window.fallbackDesktop ?? desktop;
  }

  const { selectedTab } = desktop;
  const totalSelectedTabContainerTabs = selectedTab?.tabContainer.activeTabsLength || 0;

  let tabContainer: TabContainer;
  if (
    targetId === 'split-tab' && // Split view
    selectedTab &&
    totalSelectedTabContainerTabs < MAX_SPLIT_TABS
  ) {
    tabContainer = selectedTab.tabContainer;
  } else if (props?.tabContainer) {
    tabContainer = props.tabContainer;
  } else {
    if (props?.parentTabContainer) {
      tabContainer = props.parentTabContainer.createChildTabContainer(
        browser.idGenerator.nextTabContainerId,
      );
    } else {
      const justAfter = computeJustAfterId(
        targetId,
        props?.activeTabContainerId || selectedTab?.tabContainer.id,
      );
      tabContainer = desktop.createTabContainer(browser.idGenerator.nextTabContainerId, {
        justAfter,
      });
    }
  }

  let partition: Partition;
  if (partitionId) {
    partition = partitions.get(partitionId) || partitions.default;
  } else if (selectedTab && !selectedTab.tab.isInternal) {
    partition = selectedTab.tab.partition;
  } else {
    partition = partitions.default;
  }

  return { window, desktop, tabContainer, partition };
}

export function createWindowByTarget(
  browser: Browser,
  activeWindow: Window,
  targetId: string,
): Window {
  if (targetId === 'new-window') {
    const newBounds = activeWindow.bounds;
    newBounds.x += 30;
    newBounds.y += 30;

    return browser.createWindow(browser.idGenerator.nextWindowId, {
      bounds: newBounds,
      withDesktops: true,
    });
  }

  if (targetId === 'new-window-left') {
    const bounds = getNextPreviousBounds(browser, 'previous') || undefined;
    return browser.createWindow(browser.idGenerator.nextWindowId, { bounds, withDesktops: true });
  }

  if (targetId === 'new-window-right') {
    const bounds = getNextPreviousBounds(browser, 'next') || undefined;
    return browser.createWindow(browser.idGenerator.nextWindowId, { bounds, withDesktops: true });
  }

  return activeWindow;
}

export function windowOpenHadler(
  browser: Browser,
  details: HandlerDetails,
  parentTabContainer?: TabContainer,
): WindowOpenHandlerResponse {
  const { url, disposition, features } = details;

  scopeLog.info(
    `Url open handler for tab. URL: "${url}" | Disposition: "${disposition} ` +
      `| Tab container parent: "${parentTabContainer?.id || 'None'}"`,
  );

  const isPopup =
    disposition === 'new-window' && (features.includes('width=') || features.includes('height='));

  scopeLog.info(`Is popup: ${isPopup}`);

  if (isPopup) {
    scopeLog.info('Opening URL in a popup window');
    return { action: 'allow' };
  }

  if (disposition === 'foreground-tab') {
    browser.openURL(url, {
      targetId: 'current-desktop-window',
      selectTab: true,
      parentTabContainer,
    });
    return { action: 'deny' };
  }

  if (disposition === 'background-tab') {
    browser.openURL(url, { targetId: 'current-desktop-window', parentTabContainer });
    return { action: 'deny' };
  }

  if (disposition === 'new-window') {
    browser.openURL(url, { targetId: 'new-window' });
    return { action: 'deny' };
  }

  return { action: 'deny' };
}

export function notification(title: string, body: string, onClick?: () => void) {
  const notif = new Notification({ title, body });

  if (onClick) {
    notif.on('click', onClick);
  }

  notif.show();
}

export function webContentsMemoryAndCPU(wc: WebContents): {
  memory: string;
  memoryValue: number;
  cpu: string;
  cpuValue: number;
} {
  const metrics = app.getAppMetrics();
  const metric = metrics.find((m) => m.pid === wc.getOSProcessId());
  if (!metric) {
    return {
      memory: '-',
      memoryValue: 0,
      cpu: '-',
      cpuValue: 0,
    };
  }

  const memoryValue = metric ? metric.memory.workingSetSize / 1024 : 0;
  const memory = `${memoryValue.toFixed(0)} MB`;

  const cpuValue = metric ? metric.cpu.percentCPUUsage : 0;
  const cpu = `${cpuValue.toFixed(2)} %`;

  return {
    memory,
    memoryValue,
    cpu,
    cpuValue,
  };
}

export function getPartitionInfo(ses: Session): { persistent: boolean; name: string } {
  if (!ses.isPersistent()) {
    return {
      persistent: false,
      name: 'Unnamed',
    };
  }

  const p = ses.getStoragePath();
  if (!p) {
    return {
      name: 'Unnamed',
      persistent: ses.isPersistent(),
    };
  }

  return {
    persistent: true,
    name: path.basename(p),
  };
}

export function clearExpiredClosedTabs(browser: Browser) {
  if (!browser.hasClosedTabs) {
    return;
  }

  const now = Date.now();
  const closedTabs = browser.closedTabs;
  let totalTabsClosed = 0;

  for (const closedTab of closedTabs) {
    if (!closedTab.tab.closedAt) {
      continue;
    }
    const closedTime = new Date(closedTab.tab.closedAt).getTime();
    const ageInDays = (now - closedTime) / (1000 * 60 * 60 * 24);
    if (ageInDays > config.getProperty('closedTabsRetentionDays')) {
      browser.permanentlyCloseTab(closedTab.desktop, closedTab.tabContainer, closedTab.tab.id);
      totalTabsClosed++;
    }
  }

  scopeLog.info(
    `Cleared ${totalTabsClosed} expired closed tabs. Total closed tabs remaining: ${browser.closedTabs.length}`,
  );
}
