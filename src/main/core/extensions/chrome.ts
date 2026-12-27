import {
  ChromeTabs,
  ChromeAction,
  ChromeBookmarks,
  ChromePermissions,
  ChromeCookies,
  ChromeEvents,
  ChromeHistory,
  ChromeIdentity,
  ChromeNotifications,
  ChromeTabEvents,
  ChromeTabGroups,
  ChromeWindows,
} from './apis';
import type { IApiContext } from './apis/types';
import { hasApiPermission } from './apis/access';
import { Browser, Window } from '@/core';
import { TExtensionId } from '~/types';
import { sanitizeCallerUrl } from './helpers';

import log from 'electron-log';
const scopeLog = log.scope('Chrome');

const REQUIRED_PERMISSIONS: Record<string, string> = {
  bookmarks: 'bookmarks',
  history: 'history',
  identity: 'identity',
  notifications: 'notifications',
  tabGroups: 'tabGroups',
};

const EXPOSED_METHODS: Record<string, string[]> = {
  tabs: [
    'query',
    'get',
    'create',
    'duplicate',
    'update',
    'remove',
    'move',
    'group',
    'ungroup',
    'reload',
    'getCurrent',
  ],
  tabGroups: ['query', 'get', 'update', 'move'],
  windows: ['get', 'getAll', 'getCurrent', 'getLastFocused', 'create', 'remove'],
  history: ['search', 'getVisits'],
  identity: ['launchWebAuthFlow'],
  notifications: ['create', 'update', 'clear', 'getAll'],
  action: [
    'setIcon',
    'setBadgeText',
    'getBadgeText',
    'setBadgeBackgroundColor',
    'setBadgeTextColor',
    'openPopup',
  ],
  bookmarks: [
    'getTree',
    'getSubTree',
    'getChildren',
    'getRecent',
    'get',
    'search',
    'create',
    'update',
    'move',
    'remove',
    'removeTree',
  ],
  permissions: ['contains', 'getAll', 'request', 'remove'],
  cookies: ['getAll'],
};

const WINDOWLESS_APIS = new Set(['bookmarks', 'history', 'notifications', 'permissions']);
const WINDOWLESS_METHODS = new Set([
  'setIcon',
  'setBadgeText',
  'getBadgeText',
  'setBadgeBackgroundColor',
  'setBadgeTextColor',
]);

export class Chrome {
  public readonly events: ChromeEvents;
  private readonly _apis: {
    tabs: ChromeTabs;
    action: ChromeAction;
    bookmarks: ChromeBookmarks;
    permissions: ChromePermissions;
    cookies: ChromeCookies;
    tabGroups: ChromeTabGroups;
    windows: ChromeWindows;
    history: ChromeHistory;
    identity: ChromeIdentity;
    notifications: ChromeNotifications;
  };

  constructor(private readonly _browser: Browser) {
    this.events = new ChromeEvents(_browser, () => tabEvents.prime());
    const tabGroups = new ChromeTabGroups(_browser);
    const tabs = new ChromeTabs(_browser, tabGroups);
    this._apis = {
      tabs,
      tabGroups,
      windows: new ChromeWindows(_browser, tabs),
      history: new ChromeHistory(_browser),
      identity: new ChromeIdentity(_browser),
      notifications: new ChromeNotifications(_browser),
      action: new ChromeAction(_browser),
      bookmarks: new ChromeBookmarks(_browser),
      permissions: new ChromePermissions(_browser),
      cookies: new ChromeCookies(_browser),
    };
    const tabEvents = new ChromeTabEvents(_browser, tabGroups, this.events, (tabId) =>
      this._apis.action.forgetTab(tabId),
    );
    tabEvents.register();
  }

  async dispatch(
    window: Window | null,
    extensionId: TExtensionId,
    action: string,
    args: Record<string, unknown>,
    callerUrl?: string,
    context?: IApiContext,
  ): Promise<unknown> {
    const extension = this._browser.extensions.getExtension(extensionId);
    if (!extension) {
      scopeLog.error(`Extension with id ${extensionId} does not exist`);
      return;
    }

    const actionParts = action.split('.');
    if (actionParts.length !== 2) {
      scopeLog.warn(`Invalid action format: ${action}`);
      return;
    }

    const [api, method] = actionParts;
    if (!Object.hasOwn(this._apis, api)) {
      scopeLog.warn(`API not found: ${api}`);
      return;
    }

    const instance = (this._apis as any)[api];
    if (!EXPOSED_METHODS[api].includes(method)) {
      scopeLog.warn(`Method not found: ${method} in API ${api}`);
      return;
    }

    const permission = REQUIRED_PERMISSIONS[api];
    if (permission && !hasApiPermission(extension, permission)) {
      throw new Error(`Extension ${extensionId} does not have the ${permission} permission`);
    }
    if (!window && !WINDOWLESS_APIS.has(api) && !WINDOWLESS_METHODS.has(method)) {
      throw new Error('No current window.');
    }

    const safeCallerUrl = sanitizeCallerUrl(callerUrl, extensionId);

    scopeLog.info(`Dispatching ${api}.${method} with args:`, JSON.stringify(args));
    const response = await (instance[method] as CallableFunction)(
      window,
      extension,
      ...Object.values(args),
      safeCallerUrl,
      context,
    );

    return response;
  }

  get browser(): Browser {
    return this._browser;
  }

  get bookmarks(): ChromeBookmarks {
    return this._apis.bookmarks;
  }

  get tabs(): ChromeTabs {
    return this._apis.tabs;
  }

  get action(): ChromeAction {
    return this._apis.action;
  }

  get permissions(): ChromePermissions {
    return this._apis.permissions;
  }

  get cookies(): ChromeCookies {
    return this._apis.cookies;
  }
}
