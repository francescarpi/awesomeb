import { CachedStore } from '@/core/store';
import {
  SessionHistoryScheme,
  SessionHistoryTabScheme,
  type ISessionHistory,
  type ISessionHistoryTab,
} from './schemes';
import { userDataPath } from '@/paths';
import { Tab } from '@/core';
import { TTabId } from '~/types';
import { validateStore } from '@/core/validation';
import { sanitizeHistory } from './helpers';

const WRITE_DELAY = 1000;

export class History {
  private readonly _store: CachedStore<ISessionHistory>;

  constructor() {
    const defaults: ISessionHistory = {
      tabs: {},
    };

    // Validate defaults before passing to electron-store
    SessionHistoryScheme.parse(defaults);

    this._store = new CachedStore<ISessionHistory>({
      name: 'history',
      cwd: userDataPath(),
      defaults,
      writeDelay: WRITE_DELAY,
    });

    // Validate what electron-store loaded from disk, fall back to defaults if corrupted
    this._store.store = validateStore(SessionHistoryScheme, this._store.store, 'History', defaults);
  }

  save(tab: Tab) {
    if (tab.partition.private || tab.webContents === undefined) {
      return;
    }

    const history = sanitizeHistory(tab.webContents, tab.historyVisits);

    // Validate before persisting
    SessionHistoryTabScheme.parse(history);

    this._store.set('tabs', { ...this._store.get('tabs'), [tab.id]: history });
  }

  get(tabId: TTabId): ISessionHistoryTab | null {
    const history = this._store.get('tabs')[tabId];
    return history ? SessionHistoryTabScheme.parse(history) : null;
  }

  clear() {
    // Validate before persisting
    SessionHistoryScheme.parse({ tabs: {} });
    this._store.set('tabs', {});
    this._store.flush();
  }

  delete(tabId: TTabId) {
    const { [tabId]: removed, ...tabs } = this._store.get('tabs');
    if (removed) {
      this._store.set('tabs', tabs);
    }
  }
}
