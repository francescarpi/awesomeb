import type { IEntity, IPartitionEntity, TWindowId } from '~/types';
import HistoryIcon from '#/icons/history.svg?raw';
import SearchIcon from '#/icons/search.svg?raw';
import { pickerManager } from '#/scripts/picker';
import { PICKER_TOKEN_KEYS, profileToken, targetToken } from '#/scripts/picker/entities';
import {
  buildQueryItems,
  filterHistory,
  resolveDefaults,
  resolveOpenParams,
  type IHistoryMatch,
} from './state';

export const NEW_TAB_I18N_KEYS = [
  'pages:newTab.placeholder',
  'pages:newTab.sections.history',
  'pages:newTab.sections.search',
  'pages:newTab.hints.open',
  ...PICKER_TOKEN_KEYS,
] as const;

export async function newTabManager(winId: TWindowId, t: Record<string, string>) {
  const [engines, profiles, targets] = await Promise.all([
    abEntities.fetch<IEntity>(winId, 'searchEngines'),
    abEntities.fetch<IPartitionEntity>(winId, 'partitions'),
    abEntities.fetch<IEntity>(winId, 'targets'),
  ]);

  const defaults = resolveDefaults(profiles, targets);

  let history: IHistoryMatch[] = [];
  let historyRequest = 0;

  await pickerManager({
    winId,
    placeholder: t['pages:newTab.placeholder'],
    acceptHint: t['pages:newTab.hints.open'],
    sections: {
      history: {
        label: t['pages:newTab.sections.history'],
        icon: { type: 'svg', svg: HistoryIcon },
      },
      search: {
        label: t['pages:newTab.sections.search'],
        icon: { type: 'svg', svg: SearchIcon },
      },
    },
    tokens: [profileToken(t, profiles, defaults.profile), targetToken(t, targets, defaults.target)],
    items: (query) => buildQueryItems(query, history, engines),
    onQueryChange: async (query) => {
      history = filterHistory(history, query);
      const request = ++historyRequest;
      const matches = query.trim().length > 0 ? await abVisitHistory.autocompleteUrls(query) : [];
      if (request !== historyRequest) return false;
      history = matches;
      return true;
    },
    onAccept: (item, { query, values }) => {
      const params = resolveOpenParams(item, query, values);
      if (params) abCommands.perform(winId, 'new-tab', { ...params });
    },
  });
}
