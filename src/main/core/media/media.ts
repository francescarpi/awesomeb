import type { ICallState, TTabId } from '~/types';
import type { IMediaSessionState } from './types';
import log from 'electron-log';
import { Browser } from '@/core';

const scopeLog = log.scope('MediaManager');

export class MediaManager {
  private sessions = new Map<TTabId, IMediaSessionState>();
  private _calls = new Map<TTabId, ICallState>();

  constructor(private readonly browser: Browser) {}

  addSession(tabId: TTabId, session: IMediaSessionState) {
    this.sessions.set(tabId, session);
    this.requestInfo(tabId, 'playing');
    scopeLog.info(`Added media session for tab ${tabId}`);
  }

  removeSession(tabId: TTabId) {
    this.sessions.delete(tabId);
    this._calls.delete(tabId);
    scopeLog.info(`Removed media session for tab ${tabId}`);
    this.browser.eventsChannel.emit('media:session-updated');
  }

  requestInfo(tabId: TTabId, status: MediaSessionPlaybackState = 'none') {
    const session = this.sessions.get(tabId);
    if (session) {
      session.wc.send('media:give-me-info', { tabId, status });
      scopeLog.info(`Requested media session info for tab ${tabId}`);
    }
  }

  updateData(tabId: TTabId, data: IMediaSessionState['data']) {
    const session = this.sessions.get(tabId);
    if (session) {
      session.data = data;
      scopeLog.info(`Updated media session data for tab ${tabId}`, data);
      this.browser.eventsChannel.emit('media:session-updated');
    }
  }

  get lastSession(): IMediaSessionState | null {
    const sessions = Array.from(this.sessions.values());
    return sessions.findLast((session) => !this._calls.has(session.tabId)) ?? null;
  }

  getSession(tabId: TTabId): IMediaSessionState | null {
    return this.sessions.get(tabId) || null;
  }

  get calls(): ReadonlyMap<TTabId, ICallState> {
    return this._calls;
  }

  updateCall(tabId: TTabId, state: ICallState | null) {
    if (state) {
      this._calls.set(tabId, state);
    } else if (!this._calls.delete(tabId)) {
      return;
    }
    this.browser.eventsChannel.emit('media:session-updated');
  }
}
