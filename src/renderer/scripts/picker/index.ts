import type { TWindowId } from '~/types';
import { h, c, Renderer, type VNode, type VNodeChild } from '#/scripts/vdom';
import {
  QUERY_MODE,
  buildOptionItems,
  cycleMode,
  indexOfKey,
  initialIndex,
  itemKey,
  modeFromTrigger,
  moveIndex,
  resetLastToken,
  resolveInputChange,
  type IPickerItem,
  type IPickerOption,
  type TPickerIcon,
  type TPickerMode,
  type TTokenValues,
} from './state';

export * from './state';

export interface IPickerSection {
  label: string;
  icon?: TPickerIcon;
}

export interface IPickerToken {
  key: string;
  trigger: string;
  title: string;
  hint: string;
  section: IPickerSection;
  options: IPickerOption[];
  defaultId: string;
}

export interface IPickerAcceptContext {
  query: string;
  values: TTokenValues;
}

export interface IPickerConfig {
  winId: TWindowId;
  placeholder: string;
  acceptHint: string;
  sections: Record<string, IPickerSection>;
  tokens?: IPickerToken[];
  items: (query: string) => IPickerItem[];
  onQueryChange?: (query: string) => Promise<boolean> | void;
  onAccept: (item: IPickerItem, context: IPickerAcceptContext) => void;
  onEscape?: () => void;
}

const COMMON_KEYS = [
  'common:picker.empty',
  'common:picker.navigate',
  'common:picker.reset',
  'common:picker.close',
  'common:picker.select',
  'common:picker.cancel',
] as const;

type THint = [string[], string];

export async function pickerManager(config: IPickerConfig): Promise<void> {
  const { winId } = config;
  const input = document.getElementById('pickerInput') as HTMLInputElement;
  const tokens = config.tokens ?? [];
  const order = tokens.map((token) => token.key);
  const triggers = Object.fromEntries(tokens.map((token) => [token.key, token.trigger]));
  const defaults: TTokenValues = Object.fromEntries(
    tokens.map((token) => [token.key, token.defaultId]),
  );

  const t = await abI18n.t(
    { winId },
    COMMON_KEYS.map((key) => ({ key })),
  );

  const state = {
    mode: QUERY_MODE as TPickerMode,
    query: '',
    filter: '',
    values: { ...defaults } as TTokenValues,
    index: 0,
  };

  let navigated = false;
  let queryRequest = 0;
  let items: IPickerItem[] = [];

  input.placeholder = config.placeholder;

  rebuildItems();
  state.index = initialIndex(items);

  const tokensRenderer = new Renderer(renderTokens()).render('pickerTokens');
  const listRenderer = new Renderer(renderList()).render('pickerList', {
    onRendered: scrollToSelected,
  });
  const hintsRenderer = new Renderer(renderHints()).render('pickerHints');

  function tokenFor(mode: TPickerMode): IPickerToken | undefined {
    return tokens.find((token) => token.key === mode);
  }

  function scrollToSelected() {
    document
      .querySelector('#pickerList [data-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }

  function update() {
    tokensRenderer.update(renderTokens());
    listRenderer.update(renderList(), { onUpdated: scrollToSelected });
    hintsRenderer.update(renderHints());
  }

  function rebuildItems() {
    const token = tokenFor(state.mode);
    items = token
      ? buildOptionItems(token.key, token.options, state.filter, state.values[token.key])
      : config.items(state.query);
  }

  function queryChanged() {
    const request = ++queryRequest;
    const query = state.query;
    const pending = config.onQueryChange?.(query);
    rebuildItems();
    state.index = query ? 0 : initialIndex(items);
    update();

    pending?.then((changed) => {
      if (!changed || request !== queryRequest || state.mode !== QUERY_MODE) return;
      const selectedKey = navigated && items[state.index] ? itemKey(items[state.index]) : undefined;
      rebuildItems();
      state.index = Math.max(indexOfKey(items, selectedKey), 0);
      update();
    });
  }

  function setInputValue(value: string, caret = value.length) {
    input.value = value;
    input.setSelectionRange(caret, caret);
  }

  function enterMode(mode: TPickerMode, filter = '') {
    navigated = false;
    state.mode = mode;
    state.filter = filter;
    setInputValue(triggers[mode] + filter);
    rebuildItems();
    state.index = filter ? 0 : initialIndex(items);
    update();
  }

  function exitMode(caret?: number) {
    navigated = false;
    state.mode = QUERY_MODE;
    state.filter = '';
    setInputValue(state.query, caret);
    queryChanged();
  }

  function switchMode(mode: TPickerMode) {
    if (mode === QUERY_MODE) {
      exitMode();
    } else {
      enterMode(mode);
    }
  }

  function accept(item: IPickerItem | undefined) {
    if (!item) return;

    const token = tokenFor(state.mode);
    if (token) {
      state.values = { ...state.values, [token.key]: item.id };
      exitMode();
      return;
    }

    config.onAccept(item, { query: state.query, values: { ...state.values } });
  }

  function select(delta: number) {
    navigated = true;
    state.index = moveIndex(state.index, delta, items.length);
    update();
  }

  function caretAtEnd() {
    return input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
  }

  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;

    const triggerMode = modeFromTrigger(e.key, triggers);
    const caretAtStart = input.selectionStart === 0 && input.selectionEnd === 0;

    if (state.mode === QUERY_MODE && triggerMode && caretAtStart) {
      e.preventDefault();
      enterMode(triggerMode);
      return;
    }

    if (state.mode !== QUERY_MODE && state.filter === '' && triggerMode) {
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
        if (order.length > 0) switchMode(cycleMode(state.mode, order, e.shiftKey ? -1 : 1));
        break;
      case 'Escape':
        e.preventDefault();
        if (state.mode !== QUERY_MODE) {
          exitMode();
        } else if (input.value.length > 0) {
          state.query = '';
          setInputValue('');
          navigated = false;
          queryChanged();
        } else if (config.onEscape) {
          config.onEscape();
        } else {
          abModal.close(winId);
        }
        break;
      case 'Backspace': {
        if (state.mode !== QUERY_MODE && state.filter === '' && caretAtEnd()) {
          e.preventDefault();
          if (!e.repeat) exitMode();
        } else if (state.mode === QUERY_MODE && input.value === '' && !e.repeat) {
          const reset = resetLastToken(state.values, defaults, order);
          if (reset) {
            e.preventDefault();
            state.values = reset;
            update();
          }
        }
        break;
      }
    }
  });

  input.addEventListener('input', (e) => {
    const event = e as InputEvent;
    const change = resolveInputChange(
      {
        mode: state.mode,
        query: state.query,
        value: input.value,
        inputType: event.inputType,
        data: event.data,
        caret: input.selectionStart ?? input.value.length,
      },
      triggers,
    );

    switch (change.type) {
      case 'filter':
        state.filter = change.filter;
        rebuildItems();
        state.index = state.filter ? 0 : initialIndex(items);
        update();
        break;
      case 'enter-mode':
        state.query = change.query;
        config.onQueryChange?.(change.query);
        enterMode(change.mode, change.filter);
        break;
      case 'exit-mode':
        state.query = change.query;
        exitMode();
        break;
      case 'query':
        state.query = change.query;
        navigated = false;
        queryChanged();
        break;
    }
  });

  syncTypedBeforeReady();
  input.focus();

  function syncTypedBeforeReady() {
    const value = input.value;
    if (!value) return;

    const mode = modeFromTrigger(value.charAt(0), triggers);
    if (mode) {
      enterMode(mode, value.slice(triggers[mode].length));
      return;
    }

    state.query = value;
    queryChanged();
  }

  function keepFocus(e: Event) {
    e.preventDefault();
    input.focus();
  }

  function renderTokens(): VNode {
    return h(
      'div',
      { class: 'flex items-center gap-1.5 shrink-0' },
      ...tokens.map((token) => {
        const option = token.options.find((o) => o.id === state.values[token.key]);
        if (!option) return null;
        const active = state.mode === token.key;
        return h(
          'button',
          {
            key: token.key,
            type: 'button',
            tabindex: -1,
            title: token.title,
            class: c(
              'flex items-center gap-1.5 h-7 px-2 rounded-md text-xs cursor-pointer max-w-48',
              'bg-base-300 border border-base-content/10 hover:border-base-content/30',
              active && 'ring-1 ring-info border-info',
              state.values[token.key] === defaults[token.key] && !active && 'opacity-60',
            ),
            onmousedown: keepFocus,
            onclick: () => (active ? exitMode() : enterMode(token.key)),
          },
          renderIcon(option.icon ?? token.section.icon),
          h('span', { class: 'truncate' }, option.label),
        );
      }),
    );
  }

  function sectionFor(section: string): IPickerSection | undefined {
    return config.sections[section] ?? tokenFor(section)?.section;
  }

  function renderList(): VNode {
    if (items.length === 0) {
      return h(
        'div',
        { class: 'px-3 py-6 text-sm text-center opacity-50' },
        t['common:picker.empty'],
      );
    }

    const children: VNodeChild[] = [];
    let previousSection: string | null = null;

    items.forEach((item, idx) => {
      if (item.section !== previousSection) {
        const label = sectionFor(item.section)?.label;
        if (label) {
          children.push(
            h(
              'div',
              {
                key: `section-${item.section}`,
                class: 'text-[11px] uppercase tracking-wider opacity-50 px-3 pt-3 pb-1',
              },
              label,
            ),
          );
        }
        previousSection = item.section;
      }
      children.push(renderRow(item, idx));
    });

    return h('div', { class: 'flex flex-col' }, ...children);
  }

  function renderRow(item: IPickerItem, idx: number): VNode {
    const selected = idx === state.index;

    return h(
      'div',
      {
        key: itemKey(item),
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
      renderIcon(item.icon ?? sectionFor(item.section)?.icon),
      h(
        'span',
        { class: c('flex-1 min-w-0 truncate', item.dimmed && 'opacity-50') },
        ...markRanges(item.label, item.highlights ?? []),
      ),
      item.detail
        ? h('small', { class: 'opacity-50 text-xs shrink-0 max-w-[40%] truncate' }, item.detail)
        : null,
      item.current ? h('span', { class: 'text-info text-xs shrink-0' }, '✓') : null,
    );
  }

  function renderHints(): VNode {
    const navigate: THint = [['↑↓', '⇧J', '⇧K'], t['common:picker.navigate']];
    const hints: THint[] =
      state.mode === QUERY_MODE
        ? [
            [['↵'], config.acceptHint],
            navigate,
            ...tokens.map<THint>((token) => [[token.trigger], token.hint]),
            ...(resetLastToken(state.values, defaults, order)
              ? ([[['⌫'], t['common:picker.reset']]] as THint[])
              : []),
            [['Esc'], t['common:picker.close']],
          ]
        : [[['↵'], t['common:picker.select']], navigate, [['Esc'], t['common:picker.cancel']]];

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

function renderIcon(icon: TPickerIcon | undefined): VNodeChild {
  if (!icon) return null;

  switch (icon.type) {
    case 'svg':
      return h(
        'span',
        {
          class: 'w-4 h-4 shrink-0 opacity-70 [&>svg]:w-full [&>svg]:h-full',
          innerHTML: icon.svg,
        },
        '',
      );
    case 'swatch':
      return h(
        'span',
        {
          class: 'w-3 h-3 shrink-0 border border-base-content/60',
          style: { backgroundColor: icon.color },
        },
        '',
      );
    case 'image':
      return h('img', { class: 'w-4 h-4 shrink-0 object-contain', src: icon.src, alt: '' });
    case 'background':
      return h(
        'span',
        {
          class: 'w-4 h-4 shrink-0 rounded-sm border border-base-content/20 bg-cover bg-center',
          style: { background: icon.background },
        },
        '',
      );
    case 'text':
      return h('span', { class: 'w-4 shrink-0 text-center leading-none' }, icon.text);
  }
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
