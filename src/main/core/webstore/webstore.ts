import type { EventEmitter } from 'events';
import type { IpcMainInvokeEvent, Session, WebContents } from 'electron';
import log from 'electron-log';
import type { IExtension, IWebStoreInstallPrompt, TExtensionId, TWindowId } from '~/types';
import type { IWebStoreInstallRequest } from './prompt';
import {
  isWebStoreUrl,
  isValidExtensionId,
  installErrorResult,
  extensionStatus,
  isCrossDocumentNavigation,
  toManagementInfo,
  toggleTargetChangedError,
  uninstallTargetChangedError,
  WEBSTORE_EVENT_CHANNEL,
  type TWebStoreResult,
} from './helpers';
import { currentLocale } from '~/i18n';
import { localizeExtension } from '@/core/extensions/messages';

const scopeLog = log.scope('WebStore');

function managementInfo(extension: IExtension) {
  return toManagementInfo(localizeExtension(extension, currentLocale()));
}

export interface IWebStoreResponse<T = unknown> {
  value?: T;
  error?: string;
}

export interface IWebStoreExtensions {
  getExtension(id: TExtensionId): IExtension | null;
  readonly all: IExtension[];
  installFromWebStore(
    id: TExtensionId,
    confirmedManifest: Record<string, unknown>,
    options: { requireAbsent: boolean },
  ): Promise<IExtension>;
  uninstall(
    id: TExtensionId,
    options: { expectSource: 'webstore'; expectManifestPath: string },
  ): Promise<void>;
  toggle(
    id: TExtensionId,
    options: { enabled: boolean; expectSource: 'webstore'; expectManifestPath: string },
  ): IExtension | null;
}

export interface IWebStoreSessions {
  isPrivateSession(ses: Session): boolean;
  isExtensionSession(ses: Session): boolean;
}

export interface IWebStoreFrame {
  readonly url: string;
  send(channel: string, ...args: unknown[]): void;
}

export interface IWebStoreTarget {
  session: Session;
  frames: IWebStoreFrame[];
}

export interface IWebStoreHost {
  confirmUninstall(extension: IExtension, sender: WebContents): Promise<boolean>;
  confirmSetEnabled(extension: IExtension, enabled: boolean, sender: WebContents): Promise<boolean>;
  confirmInstall(request: IWebStoreInstallRequest, sender: WebContents): Promise<boolean>;
  installPrompt(windowId: TWindowId, wcId: number): IWebStoreInstallPrompt | null;
  respondInstallPrompt(windowId: TWindowId, wcId: number, accepted: boolean): boolean;
  targets(): IWebStoreTarget[];
}

interface ISenderRejection {
  result: TWebStoreResult;
  error: string;
}

const INVALID_ID = 'Invalid extension id';
const APPROVAL_TTL_MS = 5 * 60 * 1000;

interface IApproval {
  manifest: Record<string, unknown>;
  dispose(): void;
}

function notFound(id: unknown): string {
  return `Failed to find extension with id ${String(id)}.`;
}

export class WebStore {
  private readonly _approved = new Map<string, IApproval>();
  private readonly _confirming = new Set<number>();

  constructor(
    private readonly _extensions: IWebStoreExtensions,
    private readonly _sessions: IWebStoreSessions,
    private readonly _host: IWebStoreHost,
  ) {}

  watch(events: EventEmitter) {
    events.on('extensions:installed', (id: TExtensionId) => {
      const extension = this.storeExtension(id);
      if (extension) this.broadcast('management.onInstalled', managementInfo(extension));
    });
    events.on('extensions:toggled', (id: TExtensionId, enabled: boolean) => {
      const extension = this.storeExtension(id);
      if (!extension) return;
      this.broadcast(
        enabled ? 'management.onEnabled' : 'management.onDisabled',
        managementInfo(extension),
      );
    });
    events.on('extensions:uninstalled', (id: TExtensionId, source?: IExtension['source']) => {
      if (source === 'webstore') this.broadcast('management.onUninstalled', id);
    });
  }

  broadcast(event: string, payload: unknown) {
    for (const { session, frames } of this._host.targets()) {
      if (this._sessions.isPrivateSession(session)) continue;
      if (!this._sessions.isExtensionSession(session)) continue;
      for (const frame of frames) {
        if (!isWebStoreUrl(frame.url)) continue;
        try {
          frame.send(WEBSTORE_EVENT_CHANNEL, event, payload);
        } catch (err) {
          scopeLog.warn(`Could not deliver ${event} to ${frame.url}`, err);
        }
      }
    }
  }

  async confirmInstall(request: IWebStoreInstallRequest, sender: WebContents): Promise<boolean> {
    try {
      return (await this._host.confirmInstall(request, sender)) === true;
    } catch (err) {
      scopeLog.error(`Install confirmation for ${request.id} failed`, err);
      return false;
    }
  }

  installPrompt(windowId: TWindowId, wcId: number): IWebStoreInstallPrompt | null {
    return this._host.installPrompt(windowId, wcId);
  }

  respondInstallPrompt(windowId: TWindowId, wcId: number, accepted: boolean): boolean {
    return this._host.respondInstallPrompt(windowId, wcId, accepted);
  }

  async beginInstall(
    event: IpcMainInvokeEvent,
    details: unknown,
  ): Promise<IWebStoreResponse<TWebStoreResult>> {
    const rejection = this.checkSender(event);
    if (rejection) return { value: rejection.result, error: rejection.error };

    const {
      id,
      manifest: rawManifest,
      localizedName,
      iconUrl,
    } = (details && typeof details === 'object' ? details : {}) as {
      id?: unknown;
      manifest?: unknown;
      localizedName?: unknown;
      iconUrl?: unknown;
    };
    if (!isValidExtensionId(id)) return { value: 'invalid_id', error: INVALID_ID };

    const manifest = parseManifest(rawManifest);
    if (!manifest) return { value: 'manifest_error', error: 'Invalid manifest' };

    if (this._extensions.getExtension(id)) {
      return { value: 'already_installed', error: 'This item is already installed' };
    }

    const senderId = event.sender.id;
    if (this._confirming.has(senderId)) {
      return { value: 'install_in_progress', error: 'An install is already in progress' };
    }

    this._confirming.add(senderId);
    let accepted: boolean;
    try {
      accepted = await this.confirmInstall({ id, manifest, localizedName, iconUrl }, event.sender);
    } finally {
      this._confirming.delete(senderId);
    }
    if (!accepted) {
      return { value: 'user_cancelled', error: 'User cancelled install' };
    }

    this.addApproval(event, id, manifest);
    return { value: '' };
  }

  async completeInstall(
    event: IpcMainInvokeEvent,
    id: unknown,
  ): Promise<IWebStoreResponse<TWebStoreResult>> {
    const rejection = this.checkSender(event);
    if (rejection) return { value: rejection.result, error: rejection.error };
    if (!isValidExtensionId(id)) return { value: 'invalid_id', error: INVALID_ID };

    const confirmedManifest = this.takeApproval(approvalKey(event, id));
    if (!confirmedManifest) {
      return { value: 'unknown_error', error: 'No pending install for this extension' };
    }

    try {
      await this._extensions.installFromWebStore(id, confirmedManifest, { requireAbsent: true });
      return {};
    } catch (err) {
      scopeLog.error(`Failed to install ${id} from the Web Store`, err);
      return {
        value: installErrorResult(err),
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async getExtensionStatus(event: IpcMainInvokeEvent, id: unknown): Promise<IWebStoreResponse> {
    const rejection = this.checkSender(event);
    if (rejection) return { error: rejection.error };
    if (!isValidExtensionId(id)) return { error: INVALID_ID };
    return { value: extensionStatus(this._extensions.getExtension(id)) };
  }

  async getAll(event: IpcMainInvokeEvent): Promise<IWebStoreResponse> {
    const rejection = this.checkSender(event);
    if (rejection) return { error: rejection.error };
    return {
      value: this._extensions.all
        .filter((extension) => extension.source === 'webstore')
        .map(managementInfo),
    };
  }

  async get(event: IpcMainInvokeEvent, id: unknown): Promise<IWebStoreResponse> {
    const rejection = this.checkSender(event);
    if (rejection) return { error: rejection.error };
    const extension = isValidExtensionId(id) ? this.storeExtension(id) : null;
    if (!extension) return { error: notFound(id) };
    return { value: managementInfo(extension) };
  }

  async uninstall(
    event: IpcMainInvokeEvent,
    id: unknown,
    _options?: unknown,
  ): Promise<IWebStoreResponse<never>> {
    const rejection = this.checkSender(event);
    if (rejection) return { error: rejection.error };
    if (!isValidExtensionId(id)) return { error: INVALID_ID };
    const extension = this.storeExtension(id);
    if (!extension) return { error: notFound(id) };

    try {
      if (!(await this._host.confirmUninstall(extension, event.sender))) {
        return { error: 'User cancelled uninstall' };
      }
      await this._extensions.uninstall(id, {
        expectSource: 'webstore',
        expectManifestPath: extension.manifestPath,
      });
      return {};
    } catch (err) {
      scopeLog.error(`Failed to uninstall ${id} from the Web Store`, err);
      if (err instanceof Error && err.message === uninstallTargetChangedError(id)) {
        return { error: notFound(id) };
      }
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }

  async setEnabled(
    event: IpcMainInvokeEvent,
    id: unknown,
    enabled: unknown,
  ): Promise<IWebStoreResponse<never>> {
    const rejection = this.checkSender(event);
    if (rejection) return { error: rejection.error };
    if (!isValidExtensionId(id)) return { error: INVALID_ID };
    if (typeof enabled !== 'boolean') return { error: 'Invalid enabled value' };
    const extension = this.storeExtension(id);
    if (!extension) return { error: notFound(id) };
    if (extension.enabled === enabled) return {};

    try {
      if (!(await this._host.confirmSetEnabled(extension, enabled, event.sender))) {
        return { error: `User cancelled ${enabled ? 'enable' : 'disable'}` };
      }
      const toggled = this._extensions.toggle(id, {
        enabled,
        expectSource: 'webstore',
        expectManifestPath: extension.manifestPath,
      });
      return toggled ? {} : { error: notFound(id) };
    } catch (err) {
      scopeLog.warn(`Failed to change the state of ${id} from the Web Store`, err);
      if (err instanceof Error && err.message === toggleTargetChangedError(id)) {
        return { error: notFound(id) };
      }
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }

  private addApproval(
    event: IpcMainInvokeEvent,
    id: TExtensionId,
    manifest: Record<string, unknown>,
  ) {
    const key = approvalKey(event, id);
    this._approved.get(key)?.dispose();
    const sender = event.sender;

    const drop = () => {
      if (this._approved.get(key) === approval) this._approved.delete(key);
      approval.dispose();
    };
    const onNavigate = (details: unknown) => {
      if (isCrossDocumentNavigation(details)) drop();
    };
    const timer = setTimeout(drop, APPROVAL_TTL_MS);
    const approval: IApproval = {
      manifest,
      dispose: () => {
        clearTimeout(timer);
        sender.removeListener('did-start-navigation', onNavigate);
      },
    };

    sender.on('did-start-navigation', onNavigate);
    this._approved.set(key, approval);
  }

  private takeApproval(key: string): Record<string, unknown> | null {
    const approval = this._approved.get(key);
    if (!approval) return null;
    this._approved.delete(key);
    approval.dispose();
    return approval.manifest;
  }

  private storeExtension(id: TExtensionId): IExtension | null {
    const extension = this._extensions.getExtension(id);
    return extension?.source === 'webstore' ? extension : null;
  }

  private checkSender(event: IpcMainInvokeEvent): ISenderRejection | null {
    const frameUrl = event.senderFrame?.url ?? '';
    if (!isWebStoreUrl(frameUrl)) {
      scopeLog.warn(`Rejected Web Store request from "${frameUrl}"`);
      return {
        result: 'unknown_error',
        error: 'Web Store APIs are only available on the Chrome Web Store',
      };
    }
    const ses = event.sender.session;
    if (this._sessions.isPrivateSession(ses)) {
      return {
        result: 'blocked_by_policy',
        error: 'Extensions cannot be installed from a private tab',
      };
    }
    if (!this._sessions.isExtensionSession(ses)) {
      return {
        result: 'blocked_by_policy',
        error: 'Extensions cannot be installed in this session',
      };
    }
    return null;
  }
}

function approvalKey(event: IpcMainInvokeEvent, id: TExtensionId): string {
  return `${event.sender.id}:${id}`;
}

function parseManifest(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}
