import { Browser, Window } from '@/core';
import type { IExtension } from '~/types';
import { hostPatternsOf } from './access';

export class ChromePermissions {
  constructor(_browser: Browser) {}

  async contains(
    _window: Window,
    extension: IExtension,
    args: chrome.permissions.Permissions,
  ): Promise<boolean> {
    const declared = extension.manifest.permissions ?? [];
    const hasPermissions = (args?.permissions ?? []).every((p) => declared.includes(p));
    const hasOrigins = (args?.origins ?? []).every((origin) =>
      hostPatternsOf(extension).includes(origin),
    );
    return hasPermissions && hasOrigins;
  }

  async request(
    window: Window,
    extension: IExtension,
    args: chrome.permissions.Permissions,
  ): Promise<boolean> {
    return this.contains(window, extension, args);
  }

  async remove(
    _window: Window,
    _extension: IExtension,
    _args: chrome.permissions.Permissions,
  ): Promise<boolean> {
    return true;
  }
}
