import { describe, it, expect } from 'vitest';
import {
  buildProfileItems,
  buildQueryItems,
  buildTargetItems,
  filterHistory,
  indexOfKey,
  initialIndex,
  itemKey,
  modeFromTrigger,
  moveIndex,
  resetLastToken,
  resolveDefaults,
  resolveOpenParams,
} from './state';
import type { IEntity, IPartitionEntity } from '~/types';

const profiles: IPartitionEntity[] = [
  { id: 'default', label: 'Default', color: '#fff' },
  { id: 'private', label: 'Private', color: '#000' },
  { id: 'work', label: 'Feina', color: '#d9473c', selected: true },
];

const targets: IEntity[] = [
  { id: 'current-desktop-window', label: 'New tab' },
  { id: 'new-window', label: 'New window' },
  { id: 'new-window-right', label: 'New right window' },
];

const engines: IEntity[] = [
  { id: 'google', label: 'Google' },
  { id: 'ddg', label: 'DuckDuckGo' },
];

describe('modeFromTrigger', () => {
  it('maps trigger characters to modes', () => {
    expect(modeFromTrigger('@')).toBe('profile');
    expect(modeFromTrigger('>')).toBe('target');
    expect(modeFromTrigger('a')).toBeNull();
  });
});

describe('resolveDefaults', () => {
  it('uses the selected profile and the first target', () => {
    expect(resolveDefaults(profiles, targets)).toEqual({
      profileId: 'work',
      targetId: 'current-desktop-window',
    });
  });

  it('falls back to the first profile when none is selected', () => {
    const unselected = profiles.map((p) => ({ ...p, selected: false }));
    expect(resolveDefaults(unselected, targets).profileId).toBe('default');
  });

  it('returns empty ids when there is nothing to choose from', () => {
    expect(resolveDefaults([], [])).toEqual({ profileId: '', targetId: '' });
  });
});

describe('buildQueryItems', () => {
  it('lists history matches before search engines', () => {
    const items = buildQueryItems(
      'git',
      [{ value: 'https://github.com', range: [[8, 11]] }],
      engines,
    );
    expect(items.map((i) => i.kind)).toEqual(['history', 'search', 'search']);
    expect(items[0]).toMatchObject({ id: 'https://github.com', highlights: [[8, 11]] });
    expect(items[1]).toMatchObject({ id: 'google', label: 'git', engine: 'Google' });
  });

  it('shows engine names when the query is empty', () => {
    const items = buildQueryItems('  ', [], engines);
    expect(items.map((i) => i.label)).toEqual(['Google', 'DuckDuckGo']);
  });
});

describe('buildProfileItems / buildTargetItems', () => {
  it('filters case-insensitively and marks the current option', () => {
    const items = buildProfileItems(profiles, 'FEI', 'work');
    expect(items).toEqual([
      { kind: 'profile', id: 'work', label: 'Feina', color: '#d9473c', current: true },
    ]);
  });

  it('returns every target when the filter is empty', () => {
    const items = buildTargetItems(targets, '', 'new-window');
    expect(items).toHaveLength(3);
    expect(items.filter((i) => i.kind === 'target' && i.current).map((i) => i.id)).toEqual([
      'new-window',
    ]);
  });
});

describe('initialIndex', () => {
  it('points to the current option', () => {
    expect(initialIndex(buildTargetItems(targets, '', 'new-window-right'))).toBe(2);
  });

  it('defaults to the first item', () => {
    expect(initialIndex(buildQueryItems('git', [], engines))).toBe(0);
  });
});

describe('moveIndex', () => {
  it('wraps around in both directions', () => {
    expect(moveIndex(2, 1, 3)).toBe(0);
    expect(moveIndex(0, -1, 3)).toBe(2);
    expect(moveIndex(0, 1, 0)).toBe(0);
  });
});

describe('resetLastToken', () => {
  const defaults = { profileId: 'work', targetId: 'current-desktop-window' };

  it('resets the target before the profile', () => {
    expect(resetLastToken({ profileId: 'private', targetId: 'new-window' }, defaults)).toEqual({
      profileId: 'private',
      targetId: 'current-desktop-window',
    });
  });

  it('resets the profile once the target is the default', () => {
    expect(
      resetLastToken({ profileId: 'private', targetId: 'current-desktop-window' }, defaults),
    ).toEqual(defaults);
  });

  it('returns null when both are defaults', () => {
    expect(resetLastToken(defaults, defaults)).toBeNull();
  });
});

describe('resolveOpenParams', () => {
  const state = { query: 'git', profileId: 'private', targetId: 'new-window' };

  it('opens a history url directly', () => {
    const [item] = buildQueryItems('git', [{ value: 'https://github.com', range: [] }], engines);
    expect(resolveOpenParams(item, state)).toEqual({
      query: 'https://github.com',
      partitionId: 'private',
      searchEngineCode: '',
      targetId: 'new-window',
    });
  });

  it('searches the query with the selected engine', () => {
    const items = buildQueryItems('git', [], engines);
    expect(resolveOpenParams(items[1], state)).toEqual({
      query: 'git',
      partitionId: 'private',
      searchEngineCode: 'ddg',
      targetId: 'new-window',
    });
  });

  it('does nothing for an empty query or non-openable items', () => {
    const items = buildQueryItems('', [], engines);
    expect(resolveOpenParams(items[0], { ...state, query: ' ' })).toBeNull();
    expect(resolveOpenParams(buildProfileItems(profiles, '', 'work')[0], state)).toBeNull();
    expect(resolveOpenParams(undefined, state)).toBeNull();
  });
});

describe('filterHistory', () => {
  const history = [
    { value: 'https://github.com', range: [[8, 11]] as Array<[number, number]> },
    { value: 'https://gitlab.com', range: [[8, 11]] as Array<[number, number]> },
  ];

  it('keeps only matches for the new query and recomputes their highlights', () => {
    expect(filterHistory(history, 'HUB')).toEqual([
      { value: 'https://github.com', range: [[11, 14]] },
    ]);
  });

  it('drops everything when the query is empty', () => {
    expect(filterHistory(history, '  ')).toEqual([]);
  });
});

describe('itemKey / indexOfKey', () => {
  it('finds an item by kind and id', () => {
    const items = buildQueryItems('git', [{ value: 'google', range: [] }], engines);
    expect(itemKey(items[1])).toBe('search-google');
    expect(indexOfKey(items, 'search-google')).toBe(1);
  });

  it('returns -1 for a missing or undefined key', () => {
    const items = buildQueryItems('git', [], engines);
    expect(indexOfKey(items, 'history-https://github.com')).toBe(-1);
    expect(indexOfKey(items, undefined)).toBe(-1);
  });
});
