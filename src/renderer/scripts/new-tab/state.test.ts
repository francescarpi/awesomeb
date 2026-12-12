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
  resolveInputChange,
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

describe('resolveInputChange', () => {
  const base = { query: 'github', inputType: 'insertText', data: 'x' };

  describe('in query mode', () => {
    it('updates the query on regular typing', () => {
      expect(resolveInputChange({ ...base, mode: 'query', value: 'githubx', caret: 7 })).toEqual({
        type: 'query',
        query: 'githubx',
      });
    });

    it('enters profile mode when @ replaces the whole text', () => {
      expect(
        resolveInputChange({ ...base, mode: 'query', value: '@', data: '@', caret: 1 }),
      ).toEqual({ type: 'enter-mode', mode: 'profile', filter: '', query: '' });
    });

    it('keeps the rest of the text as the query when > is typed at the start', () => {
      expect(
        resolveInputChange({ ...base, mode: 'query', value: '>github', data: '>', caret: 1 }),
      ).toEqual({ type: 'enter-mode', mode: 'target', filter: '', query: 'github' });
    });

    it('keeps a pasted leading trigger as literal text', () => {
      expect(
        resolveInputChange({
          ...base,
          mode: 'query',
          value: '@user',
          inputType: 'insertFromPaste',
          data: null,
          caret: 5,
        }),
      ).toEqual({ type: 'query', query: '@user' });
    });

    it('keeps a dropped leading trigger as literal text', () => {
      expect(
        resolveInputChange({
          ...base,
          mode: 'query',
          value: '>xrust docs',
          inputType: 'insertFromDrop',
          data: null,
          caret: 2,
        }),
      ).toEqual({ type: 'query', query: '>xrust docs' });
    });

    it('does not switch mode when a deletion leaves a trigger first', () => {
      expect(
        resolveInputChange({
          ...base,
          mode: 'query',
          value: '@b.com',
          inputType: 'deleteContentBackward',
          data: null,
          caret: 0,
        }),
      ).toEqual({ type: 'query', query: '@b.com' });
    });

    it('does not switch mode when typing after a literal leading trigger', () => {
      expect(
        resolveInputChange({ ...base, mode: 'query', value: '@userx', data: 'x', caret: 6 }),
      ).toEqual({ type: 'query', query: '@userx' });
    });

    it('does not switch mode when a trigger is typed after the first position', () => {
      expect(
        resolveInputChange({ ...base, mode: 'query', value: '@@foo', data: '@', caret: 2 }),
      ).toEqual({ type: 'query', query: '@@foo' });
    });

    it('treats a missing input type as plain text', () => {
      expect(
        resolveInputChange({
          ...base,
          mode: 'query',
          value: '@x',
          inputType: undefined,
          data: undefined,
          caret: 2,
        }),
      ).toEqual({ type: 'query', query: '@x' });
    });
  });

  describe('in profile or destination mode', () => {
    it('updates the filter while the trigger stays first', () => {
      expect(
        resolveInputChange({ ...base, mode: 'profile', value: '@wor', data: 'r', caret: 4 }),
      ).toEqual({ type: 'filter', filter: 'wor' });
    });

    it('restores the saved query when the trigger is deleted', () => {
      expect(
        resolveInputChange({
          ...base,
          mode: 'profile',
          value: 'wo',
          inputType: 'deleteContentBackward',
          data: null,
          caret: 0,
        }),
      ).toEqual({ type: 'exit-mode', query: 'github' });
    });

    it('uses the typed text as the query when it replaces the filter', () => {
      expect(
        resolveInputChange({ ...base, mode: 'profile', value: 'x', data: 'x', caret: 1 }),
      ).toEqual({ type: 'exit-mode', query: 'x' });
    });

    it('uses pasted text as the query when it replaces the filter', () => {
      expect(
        resolveInputChange({
          ...base,
          mode: 'target',
          value: '@user',
          inputType: 'insertFromPaste',
          data: null,
          caret: 5,
        }),
      ).toEqual({ type: 'exit-mode', query: '@user' });
    });

    it('switches to the other mode when its trigger replaces the filter', () => {
      expect(
        resolveInputChange({ ...base, mode: 'profile', value: '>', data: '>', caret: 1 }),
      ).toEqual({ type: 'enter-mode', mode: 'target', filter: '', query: 'github' });
    });
  });
});
