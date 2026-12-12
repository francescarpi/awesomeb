import type { IEntity, IPartitionEntity, TWindowId } from '~/types';
import { h, c, Renderer, type VNode, type VNodeChild } from '#/scripts/vdom';
import HistoryIcon from '#/icons/history.svg?raw';
import SearchIcon from '#/icons/search.svg?raw';
import TabIcon from '#/icons/tab.svg?raw';
import {
  MODE_TRIGGERS,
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
  type IHistoryMatch,
  type INewTabState,
  type TNewTabItem,
  type TNewTabMode,
} from './state';

export const NEW_TAB_I18N_KEYS = [
  'pages:newTab.placeholder',
  'pages:newTab.empty',
  'pages:newTab.sections.history',
  'pages:newTab.sections.search',
  'pages:newTab.sections.profile',
  'pages:newTab.sections.target',
  'pages:newTab.tokens.profile',
  'pages:newTab.tokens.target',
  'pages:newTab.hints.open',
  'pages:newTab.hints.profile',
  'pages:newTab.hints.target',
  'pages:newTab.hints.reset',
  'pages:newTab.hints.close',
  'pages:newTab.hints.select',
  'pages:newTab.hints.navigate',
  'pages:newTab.hints.cancel',
] as const;

type TI18n = Record<string, string>;

type THint = [string[], string];

const SECTION_KEYS: Record<TNewTabItem['kind'], string> = {
  history: 'pages:newTab.sections.history',
  search: 'pages:newTab.sections.search',
  profile: 'pages:newTab.sections.profile',
  target: 'pages:newTab.sections.target',
};

export async function newTabManager(winId: TWindowId, t: TI18n) {
  const input = document.getElementById('newTabInput') as HTMLInputElement;

  const [engines, profiles, targets] = await Promise.all([
    abEntities.fetch<IEntity>(winId, 'searchEngines'),
    abEntities.fetch<IPartitionEntity>(winId, 'partitions'),
    abEntities.fetch<IEntity>(winId, 'targets'),
  ]);

  const defaults = resolveDefaults(profiles, targets);

  const state: INewTabState = {
    mode: 'query',
    query: '',
    filter: '',
    profileId: defaults.profileId,
    targetId: defaults.targetId,
    index: 0,
  };

  let history: IHistoryMatch[] = [];
  let historyRequest = 0;
  let navigated = false;
  let items: TNewTabItem[] = buildQueryItems('', history, engines);

  input.placeholder = t['pages:newTab.placeholder'];

  const tokensRenderer = new Renderer(renderTokens()).render('newTabTokens');
  const listRenderer = new Renderer(renderList()).render('newTabList');
  const hintsRenderer = new Renderer(renderHints()).render('newTabHints');

  function update() {
    tokensRenderer.update(renderTokens());
    listRenderer.update(renderList(), {
      onUpdated: () => {
        document
          .querySelector('#newTabList [data-selected="true"]')
          ?.scrollIntoView({ block: 'nearest' });
      },
    });
    hintsRenderer.update(renderHints());
  }

  function rebuildItems() {
    if (state.mode === 'profile') {
      items = buildProfileItems(profiles, state.filter, state.profileId);
    } else if (state.mode === 'target') {
      items = buildTargetItems(targets, state.filter, state.targetId);
    } else {
      items = buildQueryItems(state.query, history, engines);
    }
  }

  async function refreshHistory() {
    const request = ++historyRequest;
    const query = state.query;
    const matches = query.trim().length > 0 ? await abVisitHistory.autocompleteUrls(query) : [];
    if (request !== historyRequest) return;
    history = matches;
    if (state.mode !== 'query') return;
    const selectedKey = navigated && items[state.index] ? itemKey(items[state.index]) : undefined;
    rebuildItems();
    state.index = Math.max(indexOfKey(items, selectedKey), 0);
    update();
  }

  function setInputValue(value: string, caret = value.length) {
    input.value = value;
    input.setSelectionRange(caret, caret);
  }

  function enterMode(mode: Exclude<TNewTabMode, 'query'>, filter = '') {
    navigated = false;
    state.mode = mode;
    state.filter = filter;
    setInputValue(MODE_TRIGGERS[mode] + filter);
    rebuildItems();
    state.index = filter ? 0 : initialIndex(items);
    update();
  }

  function exitMode(caret?: number) {
    navigated = false;
    state.mode = 'query';
    state.filter = '';
    setInputValue(state.query, caret);
    history = filterHistory(history, state.query);
    rebuildItems();
    state.index = 0;
    update();
    refreshHistory();
  }

  function accept(item: TNewTabItem | undefined) {
    if (!item) return;

    if (item.kind === 'profile') {
      state.profileId = item.id;
      exitMode();
      return;
    }

    if (item.kind === 'target') {
      state.targetId = item.id;
      exitMode();
      return;
    }

    const params = resolveOpenParams(item, state);
    if (params) abCommands.perform(winId, 'new-tab', { ...params });
  }

  function select(delta: number) {
    navigated = true;
    state.index = moveIndex(state.index, delta, items.length);
    update();
  }

  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;

    const triggerMode = modeFromTrigger(e.key);
    const caretAtStart = input.selectionStart === 0 && input.selectionEnd === 0;

    if (state.mode === 'query' && triggerMode && caretAtStart) {
      e.preventDefault();
      enterMode(triggerMode);
      return;
    }

    if (state.mode !== 'query' && state.filter === '' && triggerMode) {
      e.preventDefault();
      if (triggerMode === state.mode) {
        state.query = e.key + state.query;
        exitMode(e.key.length);
      } else {
        enterMode(triggerMode);
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
      case 'J':
        e.preventDefault();
        select(1);
        break;
      case 'ArrowUp':
      case 'K':
        e.preventDefault();
        select(-1);
        break;
      case 'Enter':
        e.preventDefault();
        accept(items[state.index]);
        break;
      case 'Tab':
        e.preventDefault();
        break;
      case 'Escape':
        e.preventDefault();
        if (state.mode !== 'query') {
          exitMode();
        } else if (input.value.length > 0) {
          state.query = '';
          setInputValue('');
          navigated = false;
          history = [];
          rebuildItems();
          state.index = 0;
          update();
          refreshHistory();
        } else {
          abModal.close(winId);
        }
        break;
      case 'Backspace': {
        if (state.mode !== 'query' && state.filter === '' && caretAtEnd()) {
          e.preventDefault();
          if (!e.repeat) exitMode();
        } else if (state.mode === 'query' && input.value === '' && !e.repeat) {
          const reset = resetLastToken(state, defaults);
          if (reset) {
            e.preventDefault();
            Object.assign(state, reset);
            update();
          }
        }
        break;
      }
    }
  });

  function caretAtEnd() {
    return input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
  }

  input.addEventListener('input', (e) => {
    const event = e as InputEvent;
    const change = resolveInputChange({
      mode: state.mode,
      query: state.query,
      value: input.value,
      inputType: event.inputType,
      data: event.data,
      caret: input.selectionStart ?? input.value.length,
    });

    switch (change.type) {
      case 'filter':
        state.filter = change.filter;
        rebuildItems();
        state.index = state.filter ? 0 : initialIndex(items);
        update();
        break;
      case 'enter-mode':
        state.query = change.query;
        history = filterHistory(history, change.query);
        enterMode(change.mode, change.filter);
        break;
      case 'exit-mode':
        state.query = change.query;
        exitMode();
        break;
      case 'query':
        state.query = change.query;
        navigated = false;
        history = filterHistory(history, change.query);
        rebuildItems();
        state.index = 0;
        update();
        refreshHistory();
        break;
    }
  });

  syncTypedBeforeReady();
  input.focus();

  function syncTypedBeforeReady() {
    const value = input.value;
    if (!value) return;

    const mode = modeFromTrigger(value.charAt(0));
    if (mode) {
      enterMode(mode, value.slice(MODE_TRIGGERS[mode].length));
      return;
    }

    state.query = value;
    rebuildItems();
    update();
    refreshHistory();
  }

  function keepFocus(e: Event) {
    e.preventDefault();
    input.focus();
  }

  function renderTokens(): VNode {
    const profile = profiles.find((p) => p.id === state.profileId);
    const target = targets.find((tg) => tg.id === state.targetId);

    return h(
      'div',
      { class: 'flex items-center gap-1.5 shrink-0' },
      profile &&
        token({
          key: 'profile',
          title: t['pages:newTab.tokens.profile'],
          active: state.mode === 'profile',
          isDefault: state.profileId === defaults.profileId,
          onClick: () => (state.mode === 'profile' ? exitMode() : enterMode('profile')),
          icon: swatch(profile.color),
          label: profile.label,
        }),
      target &&
        token({
          key: 'target',
          title: t['pages:newTab.tokens.target'],
          active: state.mode === 'target',
          isDefault: state.targetId === defaults.targetId,
          onClick: () => (state.mode === 'target' ? exitMode() : enterMode('target')),
          icon: svgIcon(TabIcon),
          label: target.label,
        }),
    );
  }

  function token(props: {
    key: string;
    title: string;
    active: boolean;
    isDefault: boolean;
    onClick: () => void;
    icon: VNode;
    label: string;
  }): VNode {
    return h(
      'button',
      {
        key: props.key,
        type: 'button',
        tabindex: -1,
        title: props.title,
        class: c(
          'flex items-center gap-1.5 h-7 px-2 rounded-md text-xs cursor-pointer max-w-48',
          'bg-base-300 border border-base-content/10 hover:border-base-content/30',
          props.active && 'ring-1 ring-info border-info',
          props.isDefault && !props.active && 'opacity-60',
        ),
        onmousedown: keepFocus,
        onclick: props.onClick,
      },
      props.icon,
      h('span', { class: 'truncate' }, props.label),
    );
  }

  function renderList(): VNode {
    if (items.length === 0) {
      return h(
        'div',
        { class: 'px-3 py-6 text-sm text-center opacity-50' },
        t['pages:newTab.empty'],
      );
    }

    const children: VNodeChild[] = [];
    let previousKind: TNewTabItem['kind'] | null = null;

    items.forEach((item, idx) => {
      if (item.kind !== previousKind) {
        children.push(
          h(
            'div',
            {
              key: `section-${item.kind}`,
              class: 'text-[11px] uppercase tracking-wider opacity-50 px-3 pt-3 pb-1',
            },
            t[SECTION_KEYS[item.kind]],
          ),
        );
        previousKind = item.kind;
      }
      children.push(renderRow(item, idx));
    });

    return h('div', { class: 'flex flex-col' }, ...children);
  }

  function renderRow(item: TNewTabItem, idx: number): VNode {
    const selected = idx === state.index;

    return h(
      'div',
      {
        key: `${item.kind}-${item.id}`,
        'data-selected': String(selected),
        class: c(
          'flex items-center gap-2.5 px-3 py-1.5 rounded-md text-sm cursor-pointer',
          '[&_mark]:text-info [&_mark]:bg-transparent',
          selected ? 'bg-neutral text-neutral-content' : 'hover:bg-base-300',
        ),
        onmousedown: keepFocus,
        onclick: () => {
          state.index = idx;
          accept(item);
        },
      },
      rowIcon(item),
      h('span', { class: 'flex-1 min-w-0 truncate' }, ...highlighted(item)),
      rowExtra(item),
    );
  }

  function rowIcon(item: TNewTabItem): VNode {
    switch (item.kind) {
      case 'history':
        return svgIcon(HistoryIcon);
      case 'search':
        return svgIcon(SearchIcon);
      case 'profile':
        return swatch(item.color);
      case 'target':
        return svgIcon(TabIcon);
    }
  }

  function rowExtra(item: TNewTabItem): VNodeChild {
    if (item.kind === 'search' && item.label !== item.engine) {
      return h('small', { class: 'opacity-50 text-xs shrink-0' }, item.engine);
    }
    if ((item.kind === 'profile' || item.kind === 'target') && item.current) {
      return h('span', { class: 'text-info text-xs shrink-0' }, '✓');
    }
    return null;
  }

  function highlighted(item: TNewTabItem): VNodeChild[] {
    if (item.kind === 'history') return markRanges(item.label, item.highlights);
    if ((item.kind === 'profile' || item.kind === 'target') && state.filter.trim()) {
      const needle = state.filter.trim().toLowerCase();
      const start = item.label.toLowerCase().indexOf(needle);
      if (start >= 0) return markRanges(item.label, [[start, start + needle.length]]);
    }
    return [item.label];
  }

  function renderHints(): VNode {
    const navigate: THint = [['↑↓', '⇧J', '⇧K'], t['pages:newTab.hints.navigate']];
    const hints: THint[] =
      state.mode === 'query'
        ? [
            [['↵'], t['pages:newTab.hints.open']],
            navigate,
            [[MODE_TRIGGERS.profile], t['pages:newTab.hints.profile']],
            [[MODE_TRIGGERS.target], t['pages:newTab.hints.target']],
            ...(resetLastToken(state, defaults)
              ? ([[['⌫'], t['pages:newTab.hints.reset']]] as THint[])
              : []),
            [['Esc'], t['pages:newTab.hints.close']],
          ]
        : [
            [['↵'], t['pages:newTab.hints.select']],
            navigate,
            [['Esc'], t['pages:newTab.hints.cancel']],
          ];

    return h(
      'div',
      { class: 'flex flex-wrap items-center gap-4 text-xs opacity-60' },
      ...hints.map(([keys, label]) =>
        h(
          'span',
          { key: `${keys.join('')}-${label}`, class: 'inline-flex items-center gap-1' },
          ...keys.map((key) => h('kbd', { class: 'kbd kbd-xs' }, key)),
          h('span', { class: 'ml-0.5' }, label),
        ),
      ),
    );
  }
}

function svgIcon(svg: string): VNode {
  return h(
    'span',
    { class: 'w-4 h-4 shrink-0 opacity-70 [&>svg]:w-full [&>svg]:h-full', innerHTML: svg },
    '',
  );
}

function swatch(color: string): VNode {
  return h(
    'span',
    {
      class: 'w-3 h-3 shrink-0 border border-base-content/60',
      style: { backgroundColor: color },
    },
    '',
  );
}

function markRanges(label: string, ranges: Array<[number, number]>): VNodeChild[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const nodes: VNodeChild[] = [];
  let cursor = 0;

  for (const [rawStart, rawEnd] of sorted) {
    const start = Math.max(cursor, Math.min(rawStart, label.length));
    const end = Math.max(start, Math.min(rawEnd, label.length));
    if (start > cursor) nodes.push(label.slice(cursor, start));
    if (end > start) nodes.push(h('mark', null, label.slice(start, end)));
    cursor = end;
  }

  if (cursor < label.length) nodes.push(label.slice(cursor));
  return nodes;
}
