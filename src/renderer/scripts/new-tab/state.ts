import type { IEntity, IPartitionEntity } from '~/types';

export type TNewTabMode = 'query' | 'profile' | 'target';

export const MODE_TRIGGERS: Record<Exclude<TNewTabMode, 'query'>, string> = {
  profile: '@',
  target: '>',
};

export interface IHistoryMatch {
  value: string;
  range: Array<[number, number]>;
}

export type TNewTabItem =
  | { kind: 'history'; id: string; label: string; highlights: Array<[number, number]> }
  | { kind: 'search'; id: string; label: string; engine: string }
  | { kind: 'profile'; id: string; label: string; color: string; current: boolean }
  | { kind: 'target'; id: string; label: string; current: boolean };

export interface INewTabState {
  mode: TNewTabMode;
  query: string;
  filter: string;
  profileId: string;
  targetId: string;
  index: number;
}

export interface INewTabDefaults {
  profileId: string;
  targetId: string;
}

export function modeFromTrigger(char: string): Exclude<TNewTabMode, 'query'> | null {
  if (char === MODE_TRIGGERS.profile) return 'profile';
  if (char === MODE_TRIGGERS.target) return 'target';
  return null;
}

export function resolveDefaults(profiles: IPartitionEntity[], targets: IEntity[]): INewTabDefaults {
  const profile = profiles.find((p) => p.selected) ?? profiles[0];
  return {
    profileId: profile?.id ?? '',
    targetId: targets[0]?.id ?? '',
  };
}

export function filterHistory(history: IHistoryMatch[], query: string): IHistoryMatch[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return history.flatMap<IHistoryMatch>((match) => {
    const start = match.value.toLowerCase().indexOf(needle);
    return start >= 0 ? [{ value: match.value, range: [[start, start + needle.length]] }] : [];
  });
}

export function buildQueryItems(
  query: string,
  history: IHistoryMatch[],
  engines: IEntity[],
): TNewTabItem[] {
  const hasQuery = query.trim().length > 0;
  return [
    ...history.map<TNewTabItem>((match) => ({
      kind: 'history',
      id: match.value,
      label: match.value,
      highlights: match.range,
    })),
    ...engines.map<TNewTabItem>((engine) => ({
      kind: 'search',
      id: engine.id,
      label: hasQuery ? query : engine.label,
      engine: engine.label,
    })),
  ];
}

function matchesFilter(label: string, filter: string): boolean {
  return label.toLowerCase().includes(filter.trim().toLowerCase());
}

export function buildProfileItems(
  profiles: IPartitionEntity[],
  filter: string,
  currentId: string,
): TNewTabItem[] {
  return profiles
    .filter((p) => matchesFilter(p.label, filter))
    .map((p) => ({
      kind: 'profile',
      id: p.id,
      label: p.label,
      color: p.color,
      current: p.id === currentId,
    }));
}

export function buildTargetItems(
  targets: IEntity[],
  filter: string,
  currentId: string,
): TNewTabItem[] {
  return targets
    .filter((target) => matchesFilter(target.label, filter))
    .map((target) => ({
      kind: 'target',
      id: target.id,
      label: target.label,
      current: target.id === currentId,
    }));
}

export function itemKey(item: TNewTabItem): string {
  return `${item.kind}-${item.id}`;
}

export function indexOfKey(items: TNewTabItem[], key: string | undefined): number {
  if (!key) return -1;
  return items.findIndex((item) => itemKey(item) === key);
}

export function initialIndex(items: TNewTabItem[]): number {
  const current = items.findIndex(
    (item) => (item.kind === 'profile' || item.kind === 'target') && item.current,
  );
  return current >= 0 ? current : 0;
}

export function moveIndex(index: number, delta: number, length: number): number {
  if (length === 0) return 0;
  return (index + delta + length) % length;
}

export function resetLastToken(
  state: Pick<INewTabState, 'profileId' | 'targetId'>,
  defaults: INewTabDefaults,
): Pick<INewTabState, 'profileId' | 'targetId'> | null {
  if (state.targetId !== defaults.targetId) {
    return { ...state, targetId: defaults.targetId };
  }
  if (state.profileId !== defaults.profileId) {
    return { ...state, profileId: defaults.profileId };
  }
  return null;
}

export interface INewTabOpenParams {
  query: string;
  partitionId: string;
  searchEngineCode: string;
  targetId: string;
}

export function resolveOpenParams(
  item: TNewTabItem | undefined,
  state: Pick<INewTabState, 'query' | 'profileId' | 'targetId'>,
): INewTabOpenParams | null {
  if (!item || state.query.trim().length === 0) return null;

  if (item.kind === 'history') {
    return {
      query: item.id,
      partitionId: state.profileId,
      searchEngineCode: '',
      targetId: state.targetId,
    };
  }

  if (item.kind === 'search') {
    return {
      query: state.query,
      partitionId: state.profileId,
      searchEngineCode: item.id,
      targetId: state.targetId,
    };
  }

  return null;
}
