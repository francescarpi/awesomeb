export type TDesktopId = number;

export interface ITheme {
  primary: string;
  secondary: string;
  degrees: number;
  chrome?: IChromeTheme | null;
}

export interface IChromeTheme {
  extensionId: string;
  name: string;
  frameColor?: string;
  shadeColor?: string;
  backgroundImage?: string;
  backgroundPosition?: string;
}

export interface IDesktop {
  id: TDesktopId;
  shortName: string | null;
  longName: string | null;
  selected: boolean;
  requireAttention: boolean;
  hasTabs: boolean;
  hasActiveTabs: boolean;
}

export interface IDesktopLockData {
  visit: number;
  desktopLabel: string;
  canGoBack: boolean;
  theme: ITheme;
  desktops: IDesktop[];
}
