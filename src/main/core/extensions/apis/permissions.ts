import { dialog, type MessageBoxOptions } from 'electron';
import { Browser, Window } from '@/core';
import type { IExtension, TExtensionId } from '~/types';
import { currentLocale, t } from '~/i18n';
import { describePermissions } from '@/core/webstore/permissions';
import { localizeExtension } from '../messages';
import {
  coversOriginPattern,
  hasApiPermission,
  hostPatternsOf,
  optionalPermissionsOf,
} from './access';
import type { IApiContext } from './types';

const GRANTABLE_PERMISSIONS = new Set([
  'bookmarks',
  'cookies',
  'history',
  'identity',
  'notifications',
  'tabGroups',
  'tabs',
]);

export class ChromePermissions {
  private readonly _requests = new Map<TExtensionId, Promise<boolean>>();

  constructor(private readonly browser: Browser) {}

  private missing(extension: IExtension, args: chrome.permissions.Permissions | null) {
    const hosts = hostPatternsOf(extension);
    return {
      permissions: (args?.permissions ?? []).filter((p) => !hasApiPermission(extension, p)),
      origins: (args?.origins ?? []).filter(
        (origin) => !hosts.some((granted) => coversOriginPattern(granted, origin)),
      ),
    };
  }

  async contains(
    _window: Window | null,
    extension: IExtension,
    args: chrome.permissions.Permissions,
  ): Promise<boolean> {
    const { permissions, origins } = this.missing(extension, args);
    return permissions.length === 0 && origins.length === 0;
  }

  async getAll(
    _window: Window | null,
    extension: IExtension,
  ): Promise<chrome.permissions.Permissions> {
    const declared = extension.manifest.permissions ?? [];
    const granted = extension.grantedPermissions ?? [];
    return {
      permissions: [...new Set([...declared, ...granted])].filter(
        (p) => !p.includes('://') && p !== '<all_urls>' && hasApiPermission(extension, p),
      ) as chrome.runtime.ManifestPermission[],
      origins: hostPatternsOf(extension),
    };
  }

  async request(
    window: Window | null,
    extension: IExtension,
    args: chrome.permissions.Permissions,
    _callerUrl?: string,
    context?: IApiContext,
  ): Promise<boolean> {
    const { permissions, origins } = this.missing(extension, args);
    if (permissions.length === 0 && origins.length === 0) return true;
    if (context?.worker) {
      throw new Error('This function must be called during a user gesture');
    }

    const optional = optionalPermissionsOf(extension);
    const grantable = permissions.every(
      (p) => optional.includes(p) && GRANTABLE_PERMISSIONS.has(p),
    );
    if (origins.length > 0 || !grantable) return false;

    const pending = this._requests.get(extension.id);
    if (pending) return false;

    const request = this.confirm(window, extension, permissions);
    this._requests.set(extension.id, request);
    try {
      if (!(await request)) return false;
    } finally {
      this._requests.delete(extension.id);
    }

    const current = this.browser.extensions.getExtension(extension.id);
    if (!current?.enabled) return false;
    this.browser.extensions.setGrantedPermissions(extension.id, [
      ...new Set([...(current.grantedPermissions ?? []), ...permissions]),
    ]);
    this.browser.extensions.chrome.events.emitTo(extension.id, 'permissions.onAdded', {
      permissions: { permissions, origins: [] },
    });
    return true;
  }

  async remove(
    _window: Window | null,
    extension: IExtension,
    args: chrome.permissions.Permissions,
  ): Promise<boolean> {
    const required = extension.manifest.permissions ?? [];
    const permissions = args?.permissions ?? [];
    if (permissions.some((p) => required.includes(p)) || args?.origins?.length) {
      throw new Error('You cannot remove required permissions.');
    }

    const granted = extension.grantedPermissions ?? [];
    const removed = granted.filter((p) => permissions.some((permission) => permission === p));
    if (removed.length > 0) {
      this.browser.extensions.setGrantedPermissions(
        extension.id,
        granted.filter((p) => !removed.includes(p)),
      );
      this.browser.extensions.chrome.events.emitTo(extension.id, 'permissions.onRemoved', {
        permissions: { permissions: removed, origins: [] },
      });
    }
    return true;
  }

  private async confirm(
    window: Window | null,
    extension: IExtension,
    permissions: string[],
  ): Promise<boolean> {
    const { name } = localizeExtension(extension, currentLocale()).manifest;
    const { required } = describePermissions({ permissions });
    const options: MessageBoxOptions = {
      type: 'question',
      buttons: [t('common:extensionPermissions.confirm'), t('common:cancel')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      title: t('common:extensionPermissions.title'),
      message: t('common:extensionPermissions.message', { name }),
      detail: required
        .map(({ key, params }) => `• ${t(`pages:webstoreInstall.permissions.${key}`, params)}`)
        .join('\n'),
    };
    const { response } = window
      ? await dialog.showMessageBox(window.bw, options)
      : await dialog.showMessageBox(options);
    return response === 0;
  }
}
