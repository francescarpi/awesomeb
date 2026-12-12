import { describe, it, expect } from 'vitest';
import { buildQueryItems, filterHistory, resolveDefaults, resolveOpenParams } from './state';
import type { IEntity, IPartitionEntity } from '~/types';

const profiles: IPartitionEntity[] = [
  { id: 'default', label: 'Default', color: '#fff' },
  { id: 'private', label: 'Private', color: '#000' },
  { id: 'work', label: 'Feina', color: '#d9473c', selected: true },
];

const targets: IEntity[] = [
  { id: 'current-desktop-window', label: 'New tab' },
  { id: 'new-window', label: 'New window' },
];

const engines: IEntity[] = [
  { id: 'google', label: 'Google' },
  { id: 'ddg', label: 'DuckDuckGo' },
];

describe('resolveDefaults', () => {
  it('uses the selected profile and the first target', () => {
    expect(resolveDefaults(profiles, targets)).toEqual({
      profile: 'work',
      target: 'current-desktop-window',
    });
  });

  it('falls back to the first profile when none is selected', () => {
    const unselected = profiles.map((p) => ({ ...p, selected: false }));
    expect(resolveDefaults(unselected, targets).profile).toBe('default');
  });

  it('returns empty ids when there is nothing to choose from', () => {
    expect(resolveDefaults([], [])).toEqual({ profile: '', target: '' });
  });
});

describe('buildQueryItems', () => {
  it('lists history matches before search engines', () => {
    const items = buildQueryItems(
      'git',
      [{ value: 'https://github.com', range: [[8, 11]] }],
      engines,
    );
    expect(items.map((item) => `${item.section}:${item.id}`)).toEqual([
      'history:https://github.com',
      'search:google',
      'search:ddg',
    ]);
    expect(items[0].highlights).toEqual([[8, 11]]);
    expect(items[1]).toMatchObject({ label: 'git', detail: 'Google' });
  });

  it('shows engine names when the query is empty', () => {
    const items = buildQueryItems('', [], engines);
    expect(items.map((item) => item.label)).toEqual(['Google', 'DuckDuckGo']);
    expect(items.every((item) => item.detail === undefined)).toBe(true);
  });
});

describe('resolveOpenParams', () => {
  const values = { profile: 'private', target: 'new-window' };

  it('opens a history url directly', () => {
    const [item] = buildQueryItems('git', [{ value: 'https://github.com', range: [] }], engines);
    expect(resolveOpenParams(item, 'git', values)).toEqual({
      query: 'https://github.com',
      partitionId: 'private',
      searchEngineCode: '',
      targetId: 'new-window',
    });
  });

  it('searches the query with the selected engine', () => {
    const items = buildQueryItems('git', [], engines);
    expect(resolveOpenParams(items[1], 'git', values)).toEqual({
      query: 'git',
      partitionId: 'private',
      searchEngineCode: 'ddg',
      targetId: 'new-window',
    });
  });

  it('does nothing for an empty query or non-openable items', () => {
    const items = buildQueryItems('', [], engines);
    expect(resolveOpenParams(items[0], ' ', values)).toBeNull();
    expect(
      resolveOpenParams({ section: 'profile', id: 'work', label: 'Feina' }, 'git', values),
    ).toBeNull();
    expect(resolveOpenParams(undefined, 'git', values)).toBeNull();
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

  it('matches wildcard queries like the history search does', () => {
    expect(filterHistory(history, 'git*hub')).toEqual([
      {
        value: 'https://github.com',
        range: [
          [8, 11],
          [11, 14],
        ],
      },
    ]);
    expect(filterHistory(history, 'git*.com')).toHaveLength(2);
  });

  it('drops everything when the query is empty', () => {
    expect(filterHistory(history, '  ')).toEqual([]);
  });
});
