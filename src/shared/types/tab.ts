import { TDesktopId } from './desktop';
import { TWindowId } from './window';

export type TTabId = number;
export type TTabContainerId = number;

export interface ISimpleTabContainer {
  id: TTabContainerId;
  selected: boolean;
  tabs: ITab[];
  desktopId: TDesktopId;
  isClosed: boolean;
  isSplit: boolean;
}

export interface ITabContainer extends ISimpleTabContainer {
  shortcut: number | null;
  divider: boolean;
  children: ISimpleTabContainer[];
  collapseChildren: boolean;
}

export interface ITab {
  id: TTabId;
  desktopId: TDesktopId;
  windowId: TWindowId;
  title: string;
  url: string | null;
  selected: boolean;
  partition: ITabPartition;
  suspended: boolean;
  loading: boolean;
  hasTabPreview: boolean;
  requireAttention: boolean;
  isMuted: boolean;
  favicon: string | null;
  isClosed: boolean;
  openTabsAsChild: boolean;
  floating: boolean;
  tags: ITabTag[];
  isInternal: boolean;
  emoji: string | null;
}

export interface ITabTag {
  name: string;
  color: string;
  textColor: string;
}

export interface ITabPartition {
  name: string;
  color: string;
  private: boolean;
}

export interface IURLTabData {
  safe: boolean;
  url: string;
  loading: boolean;
  tabId: TTabId;
  canGoBack: boolean;
  canGoForward: boolean;
  hasURL: boolean;
  hasSplit: boolean;
  isInternal: boolean;
}

export interface ITabSwitcherTab {
  id: TTabId;
  title: string;
  partitionColor: string;
  desktopName: string | null;
  emoji: string | null;
}

export type THistoryDirection = 'back' | 'forward';

export interface IHistoryEntry {
  index: number;
  title: string;
  url: string;
  visitedAt: number | null;
}

export interface ITabHistoryEntry extends IHistoryEntry {
  favicon: string | null;
}

export type TTabPreviewAction = 'close' | 'accept' | 'split';
