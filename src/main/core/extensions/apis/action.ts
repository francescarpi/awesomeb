import { Browser, Window } from '@/core';
import type { IExtension, IExtensionBadge, TExtensionId, TTabId } from '~/types';
import { partitionOf } from './tab-list';
import type { IApiContext } from './types';

type TColor = string | [number, number, number, number] | null | undefined;

const POPUP_MARGIN = { right: 60, top: 10 };
const HEX_COLOR = /^#[\da-f]{3,8}$/i;

function toCssColor(color: TColor): string | null {
  if (Array.isArray(color)) {
    const [r, g, b, a] = color.map(Number);
    return [r, g, b, a].every(Number.isFinite) ? `rgba(${r}, ${g}, ${b}, ${a / 255})` : null;
  }
  return typeof color === 'string' && HEX_COLOR.test(color) ? color : null;
}

export class ChromeAction {
  private readonly _badges = new Map<TExtensionId, Map<TTabId | null, Partial<IExtensionBadge>>>();

  constructor(private readonly browser: Browser) {}

  async setIcon(
    _window: Window | null,
    extension: IExtension,
    details: chrome.action.TabIconDetails,
    callerUrl?: string,
  ): Promise<void> {
    this.browser.extensions.updateIcon(extension.id, details, callerUrl);
  }

  badge(extensionId: TExtensionId, tabId: TTabId | null = null): IExtensionBadge {
    const badges = this._badges.get(extensionId);
    return {
      text: '',
      color: null,
      textColor: null,
      ...badges?.get(null),
      ...(tabId !== null && badges?.get(tabId)),
    };
  }

  clearBadges(extensionId: TExtensionId): void {
    this._badges.delete(extensionId);
  }

  forgetTab(tabId: TTabId): void {
    for (const badges of this._badges.values()) {
      badges.delete(tabId);
    }
  }

  private setBadge(
    extension: IExtension,
    tabId: TTabId | null | undefined,
    changes: Partial<IExtensionBadge>,
  ): void {
    const badges =
      this._badges.get(extension.id) ?? new Map<TTabId | null, Partial<IExtensionBadge>>();
    badges.set(tabId ?? null, { ...badges.get(tabId ?? null), ...changes });
    this._badges.set(extension.id, badges);
    this.browser.eventsChannel.emit('extensions:icon-updated', extension.id);
  }

  async setBadgeText(
    _window: Window | null,
    extension: IExtension,
    { text, tabId }: { text?: string | null; tabId?: TTabId | null },
  ): Promise<void> {
    this.setBadge(extension, tabId, { text: String(text ?? '') });
  }

  async getBadgeText(
    _window: Window | null,
    extension: IExtension,
    details: { tabId?: TTabId | null } | null,
  ): Promise<string> {
    return this.badge(extension.id, details?.tabId ?? null).text;
  }

  async setBadgeBackgroundColor(
    _window: Window | null,
    extension: IExtension,
    { color, tabId }: { color: TColor; tabId?: TTabId | null },
  ): Promise<void> {
    this.setBadge(extension, tabId, { color: toCssColor(color) });
  }

  async setBadgeTextColor(
    _window: Window | null,
    extension: IExtension,
    { color, tabId }: { color: TColor; tabId?: TTabId | null },
  ): Promise<void> {
    this.setBadge(extension, tabId, { textColor: toCssColor(color) });
  }

  async openPopup(
    window: Window,
    extension: IExtension,
    _options?: { windowId?: number } | null,
    _callerUrl?: string,
    context?: IApiContext,
  ): Promise<void> {
    if (!extension.manifest.action?.default_popup) {
      throw new Error('Extension does not have a popup on the active tab.');
    }
    if (window.isSelectedDesktopLocked) {
      throw new Error('Could not find an active browser window.');
    }
    window.bw.show();
    this.browser.extensions.closePopup(window);
    this.browser.extensions.openPopup(
      extension.id,
      window,
      partitionOf(context, window),
      window.bounds.width - POPUP_MARGIN.right,
      POPUP_MARGIN.top,
    );
  }
}
