import { TDesktopId } from './desktop';
import { TWindowId } from './window';

export type TEntityType =
  | 'commands'
  | 'desktops'
  | 'themes'
  | 'searchEngines'
  | 'partitions'
  | 'targets'
  | 'newWindowtargets'
  | 'tabs'
  | 'tabContainers'
  | 'bookmarks'
  | 'closedTabs'
  | 'layouts';

export interface IEntity {
  id: string;
  label: string;
  selected?: boolean;
  extra?: string;
  isDimmed?: boolean;
  highlights?: Array<[number, number]>;
}

export interface IDesktopEntity extends IEntity {
  shortName: string | null;
  longName: string | null;
  requireAttention: boolean;
  hasTabs: boolean;
  hasActiveTabs: boolean;
}

export interface IThemeEntity extends IEntity {
  primary: string;
  secondary: string;
  degrees: number;
  image?: string;
}

export interface IPartitionEntity extends IEntity {
  color: string;
}

export interface ITabEntity extends IEntity {
  url: string | null;
  partitionId: string;
  lastAccessed: number;
  partitionColor: string;
  suspended: boolean;
  desktopId: TDesktopId;
  windowId: TWindowId;
  emoji: string | null;
  pinnedUrl: string | null;
}

export interface ITabContainerEntity extends IEntity {}

export interface IBookmarkEntity extends IEntity {
  folderId: string;
}
