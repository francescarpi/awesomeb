import { Rectangle } from 'electron';

export type TWindowId = number;

export type TSplitDividerId = 'primary' | 'secondary';

export type TSplitDividerOrientation = 'vertical' | 'horizontal';

export interface ISplitSizes {
  primary: number;
  secondary: number;
}

export interface ISplitDivider {
  id: TSplitDividerId;
  orientation: TSplitDividerOrientation;
  bounds: Rectangle;
  start: number;
  length: number;
}

export interface ISidebarPeekData {
  enabled: boolean;
  width: number;
  windowWidth: number;
}

export interface ILayoutData {
  bookmarksBarVisible: boolean;
  sidebarCollapsed: boolean;
  areaMaximized: boolean;
  hasVisibleTabs: boolean;
  selectedTabBounds: Rectangle | null;
  selectedTabPartitionColor: string | null;
  sidebarWidth: number;
  sidebarPeek: ISidebarPeekData;
  splitDividers: ISplitDivider[];
  // True when the layout change was animated in the main process. The renderer
  // uses it to hide the selected-tab overlay while the view is sliding, since
  // it only receives the final bounds.
  animated: boolean;
}

export type TFloatingTabAction = 'select' | 'toggle-collapse' | 'unmark';

export interface IFloatingTabData {
  tabId: number;
  url: string;
  title: string;
  favicon: string | null;
  loading: boolean;
  desktopId: number;
  desktopLabel: string;
  collapsed: boolean;
  bounds: Rectangle;
}
