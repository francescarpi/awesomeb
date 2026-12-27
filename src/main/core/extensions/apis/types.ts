import type { Session } from 'electron';

export interface ITabUpdate extends chrome.tabs.UpdateProperties {
  tabId?: number | null;
}

export interface IApiContext {
  ses?: Session;
  worker?: boolean;
}
