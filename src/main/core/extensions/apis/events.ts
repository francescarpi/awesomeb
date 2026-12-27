import { setTimeout } from 'node:timers/promises';
import type { Session, WebContents } from 'electron';
import log from 'electron-log';
import { Browser, partitions } from '@/core';
import type { IExtension, TExtensionId } from '~/types';
import { ExtensionPopup } from '../popup';
import { hasApiPermission } from './access';

const scopeLog = log.scope('ChromeEvents');

const MAX_START_ATTEMPTS = 5;
const START_RETRY_DELAY = 500;

type TEventParams = object | ((extension: IExtension) => object);

interface IEmitOptions {
  permission?: string;
}

function extensionUrl(id: TExtensionId): string {
  return `chrome-extension://${id}/`;
}

export class ChromeEvents {
  private readonly _subscribers = new Map<string, Set<TExtensionId>>();
  private readonly _workers = new WeakMap<Session, Set<string>>();

  constructor(
    private readonly browser: Browser,
    private readonly onSubscribe: () => void = () => {},
  ) {}

  subscribe(extensionId: TExtensionId, eventName: string, workerSession?: Session): void {
    const subscribers = this._subscribers.get(eventName) ?? new Set();
    subscribers.add(extensionId);
    this._subscribers.set(eventName, subscribers);

    this.onSubscribe();

    if (workerSession) {
      const workers = this._workers.get(workerSession) ?? new Set();
      workers.add(`${extensionId}:${eventName}`);
      this._workers.set(workerSession, workers);
    }
  }

  unsubscribeAll(extensionId: TExtensionId): void {
    for (const subscribers of this._subscribers.values()) {
      subscribers.delete(extensionId);
    }
    for (const { ses } of partitions.allForExtensions) {
      const workers = this._workers.get(ses);
      for (const key of workers ?? []) {
        if (key.startsWith(`${extensionId}:`)) workers?.delete(key);
      }
    }
  }

  hasSubscribers(eventName: string): boolean {
    return (this._subscribers.get(eventName)?.size ?? 0) > 0;
  }

  emit(eventName: string, params: TEventParams, { permission }: IEmitOptions = {}): void {
    for (const id of this._subscribers.get(eventName) ?? []) {
      const extension = this.browser.extensions.getExtension(id);
      if (!extension?.enabled) continue;
      if (permission && !hasApiPermission(extension, permission)) continue;
      this._send(
        extension.id,
        eventName,
        typeof params === 'function' ? params(extension) : params,
      );
    }
  }

  emitTo(extensionId: TExtensionId, eventName: string, params: object): void {
    this._send(extensionId, eventName, params);
  }

  async emitToWorker(
    ses: Session,
    extensionId: TExtensionId,
    eventName: string,
    params: object,
  ): Promise<void> {
    for (let attempt = 1; attempt <= MAX_START_ATTEMPTS; attempt++) {
      try {
        const worker = await ses.serviceWorkers.startWorkerForScope(extensionUrl(extensionId));
        worker.send(`extensions:crx-event:${eventName}`, params);
        return;
      } catch (err) {
        if (attempt === MAX_START_ATTEMPTS) {
          scopeLog.warn(`Failed to send ${eventName} to the worker of ${extensionId}:`, err);
          return;
        }
        await setTimeout(START_RETRY_DELAY);
      }
      if (!this.browser.extensions.getExtension(extensionId)?.enabled) return;
    }
  }

  private _pages(extensionId: TExtensionId): WebContents[] {
    const prefix = extensionUrl(extensionId);
    const pages: WebContents[] = [];
    for (const win of this.browser.windows) {
      const popup = win.getView<ExtensionPopup>('extension-popup');
      if (popup) pages.push(popup.webContents);
    }
    for (const { tab } of this.browser.tabs) {
      if (!tab.isDestroyed) pages.push(tab.webContents);
    }
    return pages.filter((page) => !page.isDestroyed() && page.getURL().startsWith(prefix));
  }

  private _send(extensionId: TExtensionId, eventName: string, params: object): void {
    const channel = `extensions:crx-event:${eventName}`;

    for (const page of this._pages(extensionId)) {
      try {
        page.send(channel, params);
      } catch (err) {
        scopeLog.warn(`Failed to send ${eventName} to page ${page.id}:`, err);
      }
    }

    for (const { ses } of partitions.allForExtensions) {
      let running = false;
      for (const versionId of Object.keys(ses.serviceWorkers.getAllRunning())) {
        const worker = ses.serviceWorkers.getWorkerFromVersionID(Number(versionId));
        if (!worker || worker.isDestroyed()) continue;
        if (!worker.scriptURL.startsWith(extensionUrl(extensionId))) continue;
        running = true;
        try {
          worker.send(channel, params);
        } catch (err) {
          scopeLog.warn(`Failed to send ${eventName} to service worker ${versionId}:`, err);
        }
      }
      if (!running && this._workers.get(ses)?.has(`${extensionId}:${eventName}`)) {
        void this.emitToWorker(ses, extensionId, eventName, params);
      }
    }
  }
}
