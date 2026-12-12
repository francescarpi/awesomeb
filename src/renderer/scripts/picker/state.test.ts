import { describe, it, expect } from 'vitest';
import {
  buildOptionItems,
  cycleMode,
  filterItems,
  indexOfKey,
  initialIndex,
  itemKey,
  matchRange,
  modeFromTrigger,
  moveIndex,
  resetLastToken,
  resolveInputChange,
  type IPickerItem,
} from './state';

const triggers = { profile: '@', target: '>' };

const options = [
  { id: 'default', label: 'Default' },
  { id: 'private', label: 'Private' },
  { id: 'work', label: 'Feina' },
];

const items: IPickerItem[] = [
  { section: 'tabs', id: '1', label: 'GitHub' },
  { section: 'tabs', id: '2', label: 'GitLab', current: true },
  { section: 'tabs', id: '3', label: 'Docs' },
];

describe('modeFromTrigger', () => {
  it('maps trigger characters to modes', () => {
    expect(modeFromTrigger('@', triggers)).toBe('profile');
    expect(modeFromTrigger('>', triggers)).toBe('target');
    expect(modeFromTrigger('a', triggers)).toBeNull();
  });

  it('never matches without tokens', () => {
    expect(modeFromTrigger('@', {})).toBeNull();
  });
});

describe('matchRange', () => {
  it('finds a case-insensitive match', () => {
    expect(matchRange('GitHub', 'HUB')).toEqual([[3, 6]]);
  });

  it('returns an empty range for an empty filter and null without a match', () => {
    expect(matchRange('GitHub', '  ')).toEqual([]);
    expect(matchRange('GitHub', 'lab')).toBeNull();
  });
});

describe('filterItems', () => {
  it('keeps matching items and highlights the match', () => {
    expect(filterItems(items, 'git')).toEqual([
      { section: 'tabs', id: '1', label: 'GitHub', highlights: [[0, 3]] },
      { section: 'tabs', id: '2', label: 'GitLab', current: true, highlights: [[0, 3]] },
    ]);
  });

  it('returns every item for an empty filter', () => {
    expect(filterItems(items, '')).toBe(items);
  });
});

describe('buildOptionItems', () => {
  it('filters case-insensitively and marks the current option', () => {
    expect(buildOptionItems('profile', options, 'PRI', 'work')).toEqual([
      {
        section: 'profile',
        id: 'private',
        label: 'Private',
        icon: undefined,
        current: false,
        highlights: [[0, 3]],
      },
    ]);
  });

  it('returns every option when the filter is empty', () => {
    const result = buildOptionItems('profile', options, '', 'work');
    expect(result.map((item) => item.id)).toEqual(['default', 'private', 'work']);
    expect(result.find((item) => item.current)?.id).toBe('work');
  });
});

describe('initialIndex', () => {
  it('points to the current item', () => {
    expect(initialIndex(items)).toBe(1);
  });

  it('defaults to the first item', () => {
    expect(initialIndex(items.map((item) => ({ ...item, current: false })))).toBe(0);
  });
});

describe('moveIndex', () => {
  it('wraps around in both directions', () => {
    expect(moveIndex(2, 1, 3)).toBe(0);
    expect(moveIndex(0, -1, 3)).toBe(2);
    expect(moveIndex(0, 1, 0)).toBe(0);
  });
});

describe('cycleMode', () => {
  it('goes through the query and every token in order', () => {
    expect(cycleMode('query', ['profile', 'target'], 1)).toBe('profile');
    expect(cycleMode('profile', ['profile', 'target'], 1)).toBe('target');
    expect(cycleMode('target', ['profile', 'target'], 1)).toBe('query');
  });

  it('goes backwards', () => {
    expect(cycleMode('query', ['profile', 'target'], -1)).toBe('target');
    expect(cycleMode('profile', ['profile', 'target'], -1)).toBe('query');
  });
});

describe('resetLastToken', () => {
  const order = ['profile', 'target'];
  const defaults = { profile: 'work', target: 'current-desktop-window' };

  it('resets the last token first', () => {
    expect(resetLastToken({ profile: 'private', target: 'new-window' }, defaults, order)).toEqual({
      profile: 'private',
      target: 'current-desktop-window',
    });
  });

  it('resets the previous token once the last one is the default', () => {
    expect(
      resetLastToken({ profile: 'private', target: 'current-desktop-window' }, defaults, order),
    ).toEqual(defaults);
  });

  it('returns null when every token is the default', () => {
    expect(resetLastToken(defaults, defaults, order)).toBeNull();
    expect(resetLastToken({}, {}, [])).toBeNull();
  });
});

describe('itemKey / indexOfKey', () => {
  it('finds an item by section and id', () => {
    expect(itemKey(items[1])).toBe('tabs-2');
    expect(indexOfKey(items, 'tabs-3')).toBe(2);
  });

  it('returns -1 for a missing or undefined key', () => {
    expect(indexOfKey(items, 'tabs-9')).toBe(-1);
    expect(indexOfKey(items, undefined)).toBe(-1);
  });
});

describe('resolveInputChange', () => {
  const base = { query: 'github', inputType: 'insertText', data: 'x' };

  describe('in query mode', () => {
    it('updates the query on regular typing', () => {
      expect(
        resolveInputChange({ ...base, mode: 'query', value: 'githubx', caret: 7 }, triggers),
      ).toEqual({ type: 'query', query: 'githubx' });
    });

    it('enters profile mode when @ replaces the whole text', () => {
      expect(
        resolveInputChange({ ...base, mode: 'query', value: '@', data: '@', caret: 1 }, triggers),
      ).toEqual({ type: 'enter-mode', mode: 'profile', filter: '', query: '' });
    });

    it('keeps the rest of the text as the query when > is typed at the start', () => {
      expect(
        resolveInputChange(
          { ...base, mode: 'query', value: '>github', data: '>', caret: 1 },
          triggers,
        ),
      ).toEqual({ type: 'enter-mode', mode: 'target', filter: '', query: 'github' });
    });

    it('treats triggers as plain text when there are no tokens', () => {
      expect(
        resolveInputChange({ ...base, mode: 'query', value: '@', data: '@', caret: 1 }, {}),
      ).toEqual({ type: 'query', query: '@' });
    });

    it('keeps a pasted leading trigger as literal text', () => {
      expect(
        resolveInputChange(
          {
            ...base,
            mode: 'query',
            value: '@user',
            inputType: 'insertFromPaste',
            data: null,
            caret: 5,
          },
          triggers,
        ),
      ).toEqual({ type: 'query', query: '@user' });
    });

    it('keeps a dropped leading trigger as literal text', () => {
      expect(
        resolveInputChange(
          {
            ...base,
            mode: 'query',
            value: '>xrust docs',
            inputType: 'insertFromDrop',
            data: null,
            caret: 2,
          },
          triggers,
        ),
      ).toEqual({ type: 'query', query: '>xrust docs' });
    });

    it('does not switch mode when a deletion leaves a trigger first', () => {
      expect(
        resolveInputChange(
          {
            ...base,
            mode: 'query',
            value: '@b.com',
            inputType: 'deleteContentBackward',
            data: null,
            caret: 0,
          },
          triggers,
        ),
      ).toEqual({ type: 'query', query: '@b.com' });
    });

    it('does not switch mode when typing after a literal leading trigger', () => {
      expect(
        resolveInputChange(
          { ...base, mode: 'query', value: '@userx', data: 'x', caret: 6 },
          triggers,
        ),
      ).toEqual({ type: 'query', query: '@userx' });
    });

    it('does not switch mode when a trigger is typed after the first position', () => {
      expect(
        resolveInputChange(
          { ...base, mode: 'query', value: '@@foo', data: '@', caret: 2 },
          triggers,
        ),
      ).toEqual({ type: 'query', query: '@@foo' });
    });

    it('treats a missing input type as plain text', () => {
      expect(
        resolveInputChange(
          {
            ...base,
            mode: 'query',
            value: '@x',
            inputType: undefined,
            data: undefined,
            caret: 2,
          },
          triggers,
        ),
      ).toEqual({ type: 'query', query: '@x' });
    });
  });

  describe('in a token mode', () => {
    it('updates the filter while the trigger stays first', () => {
      expect(
        resolveInputChange(
          { ...base, mode: 'profile', value: '@wor', data: 'r', caret: 4 },
          triggers,
        ),
      ).toEqual({ type: 'filter', filter: 'wor' });
    });

    it('restores the saved query when the trigger is deleted', () => {
      expect(
        resolveInputChange(
          {
            ...base,
            mode: 'profile',
            value: 'wo',
            inputType: 'deleteContentBackward',
            data: null,
            caret: 0,
          },
          triggers,
        ),
      ).toEqual({ type: 'exit-mode', query: 'github' });
    });

    it('uses the typed text as the query when it replaces the filter', () => {
      expect(
        resolveInputChange({ ...base, mode: 'profile', value: 'x', data: 'x', caret: 1 }, triggers),
      ).toEqual({ type: 'exit-mode', query: 'x' });
    });

    it('uses pasted text as the query when it replaces the filter', () => {
      expect(
        resolveInputChange(
          {
            ...base,
            mode: 'target',
            value: '@user',
            inputType: 'insertFromPaste',
            data: null,
            caret: 5,
          },
          triggers,
        ),
      ).toEqual({ type: 'exit-mode', query: '@user' });
    });

    it('switches to the other mode when its trigger replaces the filter', () => {
      expect(
        resolveInputChange({ ...base, mode: 'profile', value: '>', data: '>', caret: 1 }, triggers),
      ).toEqual({ type: 'enter-mode', mode: 'target', filter: '', query: 'github' });
    });
  });
});
