import log from 'electron-log';
import type { IWebStoreInstallPrompt, TExtensionId, TWindowId } from '~/types';
import { describePermissions, type IPermissionLine } from './permissions';
import { isCrossDocumentNavigation } from './helpers';

const scopeLog = log.scope('WebStore');

export const INSTALL_PROMPT_PAGE = 'webstore-install';

const MAX_NAME_LENGTH = 128;
const MAX_ICON_URL_LENGTH = 2048;
const ICON_HOSTS = ['googleusercontent.com', 'gstatic.com'];
const MESSAGE_PLACEHOLDER = /^__MSG_.+__$/;

export interface IWebStoreInstallRequest {
  id: TExtensionId;
  manifest: Record<string, unknown>;
  localizedName?: unknown;
  iconUrl?: unknown;
}

export type TTranslate = (key: string, params?: Record<string, unknown>) => string;

export interface IPromptSender {
  readonly id: number;
  isDestroyed(): boolean;
  once(event: 'destroyed', listener: () => void): unknown;
  on(event: 'did-start-navigation', listener: (details: unknown) => void): unknown;
  removeListener(event: 'destroyed', listener: () => void): unknown;
  removeListener(event: 'did-start-navigation', listener: (details: unknown) => void): unknown;
}

export interface IPromptModal {
  readonly wcId: number;
  readonly bw: { once(event: 'closed', listener: () => void): unknown };
}

export interface IPromptWindow {
  readonly id: TWindowId;
  readonly modal: {
    open(page: string, props?: { query?: Record<string, string> }): IPromptModal;
    close(): void;
    readonly id: number | null;
  };
}

function displayable(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || MESSAGE_PLACEHOLDER.test(trimmed)) return null;
  return trimmed.slice(0, MAX_NAME_LENGTH);
}

export function installDisplayName(
  manifest: Record<string, unknown>,
  localizedName: unknown,
  id: TExtensionId,
): string {
  return displayable(localizedName) ?? displayable(manifest.name) ?? id;
}

export function installIconUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > MAX_ICON_URL_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
  const trusted = ICON_HOSTS.some(
    (host) => url.hostname === host || url.hostname.endsWith(`.${host}`),
  );
  return trusted ? url.href : null;
}

export function buildInstallPrompt(
  request: IWebStoreInstallRequest,
  translate: TTranslate,
): IWebStoreInstallPrompt {
  const { required, optional } = describePermissions(request.manifest);
  const message = (line: IPermissionLine) =>
    translate(`pages:webstoreInstall.permissions.${line.key}`, line.params);
  return {
    id: request.id,
    name: installDisplayName(request.manifest, request.localizedName, request.id),
    iconUrl: installIconUrl(request.iconUrl),
    permissions: required.length
      ? required.map(message)
      : [translate('pages:webstoreInstall.noPermissions')],
    optionalPermissions: optional.map(message),
  };
}

interface IPendingPrompt {
  prompt: IWebStoreInstallPrompt;
  wcId: number;
  settle(accepted: boolean): void;
}

export class InstallPrompts {
  private readonly _pending = new Map<TWindowId, IPendingPrompt>();

  request(
    window: IPromptWindow,
    prompt: IWebStoreInstallPrompt,
    sender: IPromptSender,
  ): Promise<boolean> {
    this._pending.get(window.id)?.settle(false);
    if (sender.isDestroyed()) return Promise.resolve(false);

    return new Promise<boolean>((resolve) => {
      let settled = false;
      let modal: IPromptModal | null = null;

      const settle = (accepted: boolean) => {
        if (settled) return;
        settled = true;
        sender.removeListener('destroyed', onSenderDestroyed);
        sender.removeListener('did-start-navigation', onSenderNavigated);
        if (this._pending.get(window.id) === pending) this._pending.delete(window.id);
        if (modal && window.modal.id === modal.wcId) window.modal.close();
        resolve(accepted);
      };
      const onSenderDestroyed = () => settle(false);
      const onSenderNavigated = (details: unknown) => {
        if (isCrossDocumentNavigation(details)) settle(false);
      };
      const pending: IPendingPrompt = { prompt, wcId: -1, settle };

      sender.once('destroyed', onSenderDestroyed);
      sender.on('did-start-navigation', onSenderNavigated);
      try {
        modal = window.modal.open(INSTALL_PROMPT_PAGE, {});
      } catch (err) {
        scopeLog.error(`Could not open the install prompt for ${prompt.id}`, err);
        settle(false);
        return;
      }
      pending.wcId = modal.wcId;
      this._pending.set(window.id, pending);
      modal.bw.once('closed', () => settle(false));
    });
  }

  get(windowId: TWindowId, wcId: number): IWebStoreInstallPrompt | null {
    const pending = this._pending.get(windowId);
    return pending && pending.wcId === wcId ? pending.prompt : null;
  }

  respond(windowId: TWindowId, wcId: number, accepted: boolean): boolean {
    const pending = this._pending.get(windowId);
    if (!pending || pending.wcId !== wcId) return false;
    pending.settle(accepted);
    return true;
  }
}
