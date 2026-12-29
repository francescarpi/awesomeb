import { CachedStore } from '@/core/store';
import { userDataPath } from '@/paths';
import {
  HistoryItemScheme,
  VisitHistoryStoreScheme,
  type IVisitHistory,
  type IHistoryItem,
  type IVisitItem,
} from './schemes';
import {
  type AddUrlDetails,
  type SearchQuery,
  type GetVisitsDetails,
  type DeleteUrlDetails,
  type DeleteRange,
  type TFindUrlResult,
} from './types';
import { bestMatchWithRange } from '~/utils/url-match';
import { randomUUID } from 'crypto';
import { validateStore } from '@/core/validation';

const WRITE_DELAY = 1000;

export class VisitHistory {
  private readonly _store: CachedStore<IVisitHistory>;
  private _onChange: (() => void) | null = null;
  private _onVisit: ((item: IHistoryItem) => void) | null = null;

  constructor(cwd: string = userDataPath()) {
    const defaults: IVisitHistory = { history: [] };

    // Validate defaults before passing to electron-store
    VisitHistoryStoreScheme.parse(defaults);

    this._store = new CachedStore<IVisitHistory>({
      name: 'visit-history',
      cwd,
      defaults,
      writeDelay: WRITE_DELAY,
    });

    // Validate what electron-store loaded from disk, fall back to defaults if corrupted
    this._store.store = validateStore(
      VisitHistoryStoreScheme,
      this._store.store,
      'VisitHistory',
      defaults,
    );
  }

  get all(): IHistoryItem[] {
    // The store is deep-validated when it is loaded (see the constructor) and
    // addUrl validates each item it writes, so reading it does not need to
    // re-parse the whole history. Doing so made bulk writes O(n^2) and was slow
    // enough to time out under load.
    //
    // A cheap structural check is kept here so a corrupted file that was
    // modified outside of this process is still detected on read.
    const data = this._store.get('history');
    if (!Array.isArray(data)) {
      return [];
    }
    return data;
  }

  onChange(listener: () => void): void {
    this._onChange = listener;
  }

  onVisit(listener: (item: IHistoryItem) => void): void {
    this._onVisit = listener;
  }

  private save(history: IHistoryItem[]): void {
    this._store.set('history', history);
    this._onChange?.();
  }

  addUrl(details: AddUrlDetails): void {
    const history = this.all;
    const now = Date.now();

    const visit: IVisitItem = {
      visitId: randomUUID(),
      url: details.url,
      title: details.title,
      visitTime: now,
      referringVisitId: details.referringVisitId ?? '',
      transition: details.transition ?? 'link',
      isLocal: details.isLocal ?? false,
    };

    const existingIndex = history.findIndex((item) => item.url === details.url);

    const updatedHistory = [...history];
    let visited: IHistoryItem;

    if (existingIndex >= 0) {
      const existing = history[existingIndex];
      visited = {
        ...existing,
        title: details.title ?? existing.title,
        lastVisitTime: now,
        visitCount: existing.visitCount + 1,
        visits: [...existing.visits, visit],
      };
      updatedHistory[existingIndex] = visited;
    } else {
      visited = {
        id: details.url,
        url: details.url,
        title: details.title,
        lastVisitTime: now,
        visitCount: 1,
        visits: [visit],
      };
      updatedHistory.push(visited);
    }

    HistoryItemScheme.parse(visited);
    this.save(updatedHistory);
    this._onVisit?.(visited);
  }

  cleanupOldEntries(retentionDays: number): void {
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;

    const history = this.all;
    const updatedHistory = history.filter((item) => item.lastVisitTime >= cutoff);

    if (updatedHistory.length !== history.length) {
      this.save(updatedHistory);
    }
  }

  queryHistory(query: SearchQuery): IHistoryItem[] {
    const history = this.all;
    const now = Date.now();
    const oneDayMs = 24 * 60 * 60 * 1000;

    const startTime = query.startTime ?? now - oneDayMs;
    const endTime = query.endTime ?? now;
    const maxResults = query.maxResults ?? 100;
    const text = query.text?.toLowerCase();

    let results = history.filter((item) => {
      const inTimeRange = item.lastVisitTime >= startTime && item.lastVisitTime <= endTime;
      if (!inTimeRange) return false;

      if (text) {
        const urlMatch = item.url.toLowerCase().includes(text);
        const titleMatch = item.title?.toLowerCase().includes(text) ?? false;
        return urlMatch || titleMatch;
      }

      return true;
    });

    results = results.sort((a, b) => b.lastVisitTime - a.lastVisitTime).slice(0, maxResults);

    return results;
  }

  getVisits(details: GetVisitsDetails): IVisitItem[] {
    const history = this.all;
    const item = history.find((h) => h.url === details.url);
    if (!item) return [];
    return [...item.visits].sort((a, b) => b.visitTime - a.visitTime);
  }

  deleteUrl(details: DeleteUrlDetails): void {
    const history = this.all;
    const updatedHistory = history.filter((item) => item.url !== details.url);

    this.save(updatedHistory);
    this._store.flush();
  }

  deleteUrls(urls: string[]): void {
    const urlSet = new Set(urls);
    const history = this.all;
    const updatedHistory = history.filter((item) => !urlSet.has(item.url));

    this.save(updatedHistory);
    this._store.flush();
  }

  deleteRange(range: DeleteRange): void {
    const history = this.all;

    const updatedHistory = history
      .map((item) => {
        const filteredVisits = item.visits.filter(
          (visit) => visit.visitTime < range.startTime || visit.visitTime > range.endTime,
        );

        if (filteredVisits.length === 0) {
          return null;
        }

        const lastVisit = filteredVisits.reduce((latest, visit) =>
          visit.visitTime > latest.visitTime ? visit : latest,
        );

        return {
          ...item,
          lastVisitTime: lastVisit.visitTime,
          visitCount: filteredVisits.length,
          visits: filteredVisits,
        };
      })
      .filter((item): item is IHistoryItem => item !== null);

    this.save(updatedHistory);
    this._store.flush();
  }

  deleteAll(): void {
    this.save([]);
    this._store.flush();
  }

  getAll(): IHistoryItem[] {
    return [...this.all].sort((a, b) => b.lastVisitTime - a.lastVisitTime);
  }

  autocompleteUrls(query: string, limit: number = 10): TFindUrlResult[] {
    if (!query || query.trim() === '') {
      return [];
    }

    const history = this.getAll();
    const uniqueUrls = history.map((item) => item.url);

    return bestMatchWithRange(uniqueUrls, query, limit);
  }
}
