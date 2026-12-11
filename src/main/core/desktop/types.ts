import { Theme } from '@/core';

export interface IDesktopProtection {
  hash: string;
  salt: string;
}

export interface IProps {
  theme?: Theme;
  shortName?: string | null;
  longName?: string | null;
  protection?: IDesktopProtection | null;
}
