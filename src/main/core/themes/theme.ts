import type { IChromeTheme } from '~/types';

export class Theme {
  constructor(
    public readonly name: string,
    public readonly primary: string,
    public readonly secondary: string,
    public readonly degrees: number,
    public readonly chrome: IChromeTheme | null = null,
  ) {}
}
