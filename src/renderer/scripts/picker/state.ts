export const QUERY_MODE = 'query';

export type TPickerMode = string;

export type TPickerTriggers = Record<string, string>;

export type TPickerIcon =
  | { type: 'svg'; svg: string }
  | { type: 'swatch'; color: string }
  | { type: 'image'; src: string }
  | { type: 'background'; background: string }
  | { type: 'text'; text: string };

export interface IPickerItem {
  section: string;
  id: string;
  label: string;
  highlights?: Array<[number, number]>;
  detail?: string;
  icon?: TPickerIcon;
  current?: boolean;
  dimmed?: boolean;
}

export interface IPickerOption {
  id: string;
  label: string;
  icon?: TPickerIcon;
}

export type TTokenValues = Record<string, string>;

export function modeFromTrigger(char: string, triggers: TPickerTriggers): TPickerMode | null {
  const entry = Object.entries(triggers).find(([, trigger]) => trigger === char);
  return entry ? entry[0] : null;
}

export function matchRange(label: string, filter: string): Array<[number, number]> | null {
  const needle = filter.trim().toLowerCase();
  if (!needle) return [];
  const start = label.toLowerCase().indexOf(needle);
  return start >= 0 ? [[start, start + needle.length]] : null;
}

export function filterItems(items: IPickerItem[], filter: string): IPickerItem[] {
  if (!filter.trim()) return items;
  return items.flatMap((item) => {
    const range = matchRange(item.label, filter);
    return range ? [{ ...item, highlights: range }] : [];
  });
}

export function buildOptionItems(
  section: string,
  options: IPickerOption[],
  filter: string,
  currentId: string,
): IPickerItem[] {
  return filterItems(
    options.map((option) => ({
      section,
      id: option.id,
      label: option.label,
      icon: option.icon,
      current: option.id === currentId,
    })),
    filter,
  );
}

export function itemKey(item: IPickerItem): string {
  return `${item.section}-${item.id}`;
}

export function indexOfKey(items: IPickerItem[], key: string | undefined): number {
  if (!key) return -1;
  return items.findIndex((item) => itemKey(item) === key);
}

export function initialIndex(items: IPickerItem[]): number {
  const current = items.findIndex((item) => item.current);
  return current >= 0 ? current : 0;
}

export function moveIndex(index: number, delta: number, length: number): number {
  if (length === 0) return 0;
  return (index + delta + length) % length;
}

export function cycleMode(mode: TPickerMode, order: string[], delta: number): TPickerMode {
  const modes = [QUERY_MODE, ...order];
  const index = modes.indexOf(mode);
  return modes[moveIndex(index < 0 ? 0 : index, delta, modes.length)];
}

export function resetLastToken(
  values: TTokenValues,
  defaults: TTokenValues,
  order: string[],
): TTokenValues | null {
  for (const key of [...order].reverse()) {
    if (values[key] !== defaults[key]) {
      return { ...values, [key]: defaults[key] };
    }
  }
  return null;
}

export interface IInputChange {
  mode: TPickerMode;
  query: string;
  value: string;
  inputType: string | undefined;
  data: string | null | undefined;
  caret: number;
}

export type TInputChangeResult =
  | { type: 'query'; query: string }
  | { type: 'filter'; filter: string }
  | { type: 'enter-mode'; mode: TPickerMode; filter: string; query: string }
  | { type: 'exit-mode'; query: string };

function typedTrigger(change: IInputChange, triggers: TPickerTriggers): TPickerMode | null {
  if (change.inputType !== 'insertText' || !change.data || change.caret !== change.data.length) {
    return null;
  }
  if (!change.value.startsWith(change.data)) return null;
  return modeFromTrigger(change.data, triggers);
}

export function resolveInputChange(
  change: IInputChange,
  triggers: TPickerTriggers,
): TInputChangeResult {
  const typed = typedTrigger(change, triggers);

  if (change.mode !== QUERY_MODE) {
    const trigger = triggers[change.mode];
    if (change.value.startsWith(trigger)) {
      return { type: 'filter', filter: change.value.slice(trigger.length) };
    }
    if (typed) {
      return { type: 'enter-mode', mode: typed, filter: '', query: change.query };
    }
    if (change.inputType?.startsWith('delete')) {
      return { type: 'exit-mode', query: change.query };
    }
    return { type: 'exit-mode', query: change.value };
  }

  if (typed) {
    return {
      type: 'enter-mode',
      mode: typed,
      filter: '',
      query: change.value.slice(triggers[typed].length),
    };
  }

  return { type: 'query', query: change.value };
}
