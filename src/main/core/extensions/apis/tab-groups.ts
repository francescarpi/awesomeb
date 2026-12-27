import { Browser, Desktop, Window } from '@/core';
import type { IExtension } from '~/types';
import { t } from '~/i18n';
import { groupIdOf, isGroup, parseGroupId } from './helpers';
import { listWindowTabs } from './tab-list';

export interface IGroup {
  window: Window;
  desktop: Desktop;
}

const SHORT_NAME_LENGTH = 2;

function rename(desktop: Desktop, title: string): void {
  const longName = title.trim() || t('pages:extensions.tabGroup');
  desktop.setName([...longName].slice(0, SHORT_NAME_LENGTH).join(''), longName);
}

export class ChromeTabGroups {
  private readonly _created = new WeakSet<Desktop>();

  constructor(private readonly browser: Browser) {}

  list(): IGroup[] {
    return this.browser.windows.flatMap((window) => {
      const desktops = new Set(listWindowTabs(window).map(({ data }) => data.desktop));
      return [...desktops].filter(isGroup).map((desktop) => ({ window, desktop }));
    });
  }

  find(groupId: number): IGroup {
    const { windowId, desktopId } = parseGroupId(groupId);
    const group = this.list().find(
      ({ window, desktop }) => window.id === windowId && desktop.id === desktopId,
    );
    if (!group) {
      throw new Error(`No group with id: ${groupId}.`);
    }
    return group;
  }

  allocate(window: Window): IGroup {
    const desktop =
      window.desktops.find(
        (candidate) =>
          !isGroup(candidate) &&
          !candidate.isProtected &&
          !candidate.hasTabs &&
          candidate !== window.selectedDesktop,
      ) ?? window.createDesktop(window.desktops.length + 1);
    if (!desktop) {
      throw new Error('No desktop available for a new tab group.');
    }
    this._created.add(desktop);
    rename(desktop, '');
    return { window, desktop };
  }

  ungroupedDesktop(window: Window): Desktop {
    const available = window.desktops.filter((d) => !isGroup(d) && !d.isProtected);
    const desktop =
      available.find((d) => d === window.selectedDesktop) ??
      available[0] ??
      window.createDesktop(window.desktops.length + 1);
    if (!desktop) {
      throw new Error('No desktop available for ungrouped tabs.');
    }
    return desktop;
  }

  release(desktop: Desktop): void {
    if (this._created.has(desktop) && !desktop.hasActiveTabs) {
      this._created.delete(desktop);
      desktop.setName('', '');
    }
  }

  toChromeGroup({ window, desktop }: IGroup): chrome.tabGroups.TabGroup {
    return {
      id: groupIdOf(window, desktop),
      windowId: window.id,
      title: desktop.longName ?? '',
      color: 'grey',
      collapsed: false,
      shared: false,
    };
  }

  async query(
    _window: Window,
    _extension: IExtension,
    props: chrome.tabGroups.QueryInfo | null,
  ): Promise<chrome.tabGroups.TabGroup[]> {
    const { windowId, title, color, collapsed } = props ?? {};
    return this.list()
      .map((group) => this.toChromeGroup(group))
      .filter(
        (group) =>
          (windowId == null || group.windowId === windowId) &&
          (title == null || group.title === title) &&
          (color == null || group.color === color) &&
          (collapsed == null || group.collapsed === collapsed),
      );
  }

  async get(
    _window: Window,
    _extension: IExtension,
    groupId: number,
  ): Promise<chrome.tabGroups.TabGroup> {
    return this.toChromeGroup(this.find(groupId));
  }

  async update(
    _window: Window,
    _extension: IExtension,
    groupId: number,
    { title }: chrome.tabGroups.UpdateProperties,
  ): Promise<chrome.tabGroups.TabGroup> {
    const group = this.find(groupId);
    if (title != null && title !== group.desktop.longName) {
      rename(group.desktop, title);
    }
    return this.toChromeGroup(group);
  }

  async move(
    _window: Window,
    _extension: IExtension,
    groupId: number,
    _props: chrome.tabGroups.MoveProperties,
  ): Promise<chrome.tabGroups.TabGroup> {
    return this.toChromeGroup(this.find(groupId));
  }
}
