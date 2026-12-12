import type { IEntity, IPartitionEntity } from '~/types';
import { bestMatchWithRange } from '~/utils/url-match';
import type { IPickerItem, TTokenValues } from '#/scripts/picker/state';

export interface IHistoryMatch {
  value: string;
  range: Array<[number, number]>;
}

export function resolveDefaults(profiles: IPartitionEntity[], targets: IEntity[]): TTokenValues {
  const profile = profiles.find((p) => p.selected) ?? profiles[0];
  return {
    profile: profile?.id ?? '',
    target: targets[0]?.id ?? '',
  };
}

export function filterHistory(history: IHistoryMatch[], query: string): IHistoryMatch[] {
  return bestMatchWithRange(
    history.map((match) => match.value),
    query,
    history.length,
  );
}

export function buildQueryItems(
  query: string,
  history: IHistoryMatch[],
  engines: IEntity[],
): IPickerItem[] {
  const hasQuery = query.trim().length > 0;
  return [
    ...history.map<IPickerItem>((match) => ({
      section: 'history',
      id: match.value,
      label: match.value,
      highlights: match.range,
    })),
    ...engines.map<IPickerItem>((engine) => ({
      section: 'search',
      id: engine.id,
      label: hasQuery ? query : engine.label,
      detail: hasQuery && query !== engine.label ? engine.label : undefined,
    })),
  ];
}

export interface INewTabOpenParams {
  query: string;
  partitionId: string;
  searchEngineCode: string;
  targetId: string;
}

export function resolveOpenParams(
  item: IPickerItem | undefined,
  query: string,
  values: TTokenValues,
): INewTabOpenParams | null {
  if (!item || query.trim().length === 0) return null;

  if (item.section === 'history') {
    return {
      query: item.id,
      partitionId: values.profile,
      searchEngineCode: '',
      targetId: values.target,
    };
  }

  if (item.section === 'search') {
    return {
      query,
      partitionId: values.profile,
      searchEngineCode: item.id,
      targetId: values.target,
    };
  }

  return null;
}
