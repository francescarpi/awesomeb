import { randomUUID } from 'node:crypto';
import { Notification, nativeImage } from 'electron';
import { Browser, Window } from '@/core';
import type { IExtension, TExtensionId } from '~/types';
import { loadIcon } from '../helpers';

interface INotificationOptions {
  title?: string;
  message?: string;
  iconUrl?: string;
  silent?: boolean;
}

interface IShown {
  options: INotificationOptions;
  notification: Notification;
}

export class ChromeNotifications {
  private readonly _shown = new Map<TExtensionId, Map<string, IShown>>();

  constructor(private readonly browser: Browser) {}

  private shownBy(extension: IExtension): Map<string, IShown> {
    const shown = this._shown.get(extension.id) ?? new Map<string, IShown>();
    this._shown.set(extension.id, shown);
    return shown;
  }

  private show(extension: IExtension, id: string, options: INotificationOptions): void {
    const shown = this.shownBy(extension);
    const icon = loadIcon(extension.manifestPath, options.iconUrl ?? undefined) ?? extension.icon;
    const notification = new Notification({
      title: String(options.title),
      body: String(options.message),
      silent: options.silent ?? false,
      ...(icon && { icon: nativeImage.createFromDataURL(icon) }),
    });
    const { events } = this.browser.extensions.chrome;

    notification.on('click', () => {
      events.emitTo(extension.id, 'notifications.onClicked', { notificationId: id });
    });
    notification.on('close', () => {
      if (shown.get(id)?.notification !== notification) return;
      shown.delete(id);
      events.emitTo(extension.id, 'notifications.onClosed', { notificationId: id, byUser: true });
    });

    const previous = shown.get(id);
    shown.set(id, { options, notification });
    previous?.notification.close();
    notification.show();
  }

  async create(
    _window: Window | null,
    extension: IExtension,
    notificationId: string | null | undefined,
    options: INotificationOptions,
  ): Promise<string> {
    if (options?.title == null || options.message == null) {
      throw new Error(
        'Some of the required properties are missing: type, iconUrl, title, message.',
      );
    }
    const id = notificationId || randomUUID();
    this.show(extension, id, options);
    return id;
  }

  async update(
    _window: Window | null,
    extension: IExtension,
    notificationId: string,
    options: INotificationOptions,
  ): Promise<boolean> {
    const shown = this.shownBy(extension).get(notificationId);
    if (!shown) return false;
    this.show(extension, notificationId, { ...shown.options, ...options });
    return true;
  }

  async clear(
    _window: Window | null,
    extension: IExtension,
    notificationId: string,
  ): Promise<boolean> {
    const shown = this.shownBy(extension);
    const notification = shown.get(notificationId)?.notification;
    shown.delete(notificationId);
    notification?.close();
    return notification !== undefined;
  }

  async getAll(_window: Window | null, extension: IExtension): Promise<Record<string, boolean>> {
    return Object.fromEntries([...this.shownBy(extension).keys()].map((id) => [id, true]));
  }
}
