import { Browser, Window, visitHistory } from '@/core';
import type { IHistoryItem } from '@/core/visit-history';
import type { IExtension } from '~/types';

function toHistoryItem(item: IHistoryItem): chrome.history.HistoryItem {
  return {
    id: item.id,
    url: item.url,
    title: item.title ?? '',
    lastVisitTime: item.lastVisitTime,
    visitCount: item.visitCount,
    typedCount: item.visits.filter((visit) => visit.transition === 'typed').length,
  };
}

export class ChromeHistory {
  constructor(private readonly browser: Browser) {
    visitHistory.onVisit((item) => {
      this.browser.extensions.chrome.events.emit(
        'history.onVisited',
        { result: toHistoryItem(item) },
        { permission: 'history' },
      );
    });
  }

  async search(
    _window: Window | null,
    _extension: IExtension,
    { text, startTime, endTime, maxResults }: chrome.history.HistoryQuery,
  ): Promise<chrome.history.HistoryItem[]> {
    return visitHistory
      .queryHistory({
        text: text || undefined,
        startTime: startTime ?? undefined,
        endTime: endTime ?? undefined,
        maxResults: maxResults ?? undefined,
      })
      .map(toHistoryItem);
  }

  async getVisits(
    _window: Window | null,
    _extension: IExtension,
    { url }: chrome.history.UrlDetails,
  ): Promise<chrome.history.VisitItem[]> {
    return visitHistory.getVisits({ url }).map((visit) => ({
      id: url,
      visitId: visit.visitId,
      visitTime: visit.visitTime,
      referringVisitId: visit.referringVisitId,
      transition: visit.transition,
      isLocal: visit.isLocal,
    }));
  }
}
