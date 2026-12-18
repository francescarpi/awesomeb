import { Menu, type MenuItem } from 'electron';
import { config } from '@/core';
import { getActiveMap } from './helpers';

export type TShortcutInput = {
  key: string;
  code: string;
  shift: boolean;
  control: boolean;
  alt: boolean;
  meta: boolean;
};

const KEY_ALIASES: Record<string, string> = {
  plus: '+',
  left: 'arrowleft',
  right: 'arrowright',
  up: 'arrowup',
  down: 'arrowdown',
  space: ' ',
  return: 'enter',
  esc: 'escape',
  del: 'delete',
  bksp: 'backspace',
  pgup: 'pageup',
  pgdn: 'pagedown',
};

const CODE_KEYS: Record<string, string> = {
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Backquote: '`',
  IntlBackslash: '<',
  Space: ' ',
};

function keyFromCode(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  return CODE_KEYS[code] ?? null;
}

function isSymbol(key: string): boolean {
  return key.length === 1 && !/[a-z0-9 ]/.test(key);
}

export function acceleratorMatchesInput(
  accelerator: string,
  input: TShortcutInput,
  isMac: boolean = process.platform === 'darwin',
): boolean {
  const parts = accelerator.split('+');
  const rawKey = parts.pop();
  if (!rawKey) return false;

  const wanted = { shift: false, control: false, alt: false, meta: false };
  for (const part of parts) {
    switch (part.toLowerCase()) {
      case 'cmdorctrl':
      case 'commandorcontrol':
        if (isMac) wanted.meta = true;
        else wanted.control = true;
        break;
      case 'cmd':
      case 'command':
      case 'super':
      case 'meta':
        wanted.meta = true;
        break;
      case 'ctrl':
      case 'control':
        wanted.control = true;
        break;
      case 'alt':
      case 'option':
      case 'altgr':
        wanted.alt = true;
        break;
      case 'shift':
        wanted.shift = true;
        break;
      default:
        return false;
    }
  }

  const key = KEY_ALIASES[rawKey.toLowerCase()] ?? rawKey.toLowerCase();
  const inputKey = input.key.toLowerCase();

  if (wanted.control !== input.control || wanted.alt !== input.alt || wanted.meta !== input.meta) {
    return false;
  }

  if (wanted.shift === input.shift && inputKey === key) return true;
  if (!wanted.shift && input.shift && isSymbol(key) && inputKey === key) return true;

  if (wanted.shift === input.shift && (input.shift || input.alt)) {
    return keyFromCode(input.code) === key;
  }

  return false;
}

function findMenuItem(
  items: MenuItem[],
  input: TShortcutInput,
  accelerators: Set<string>,
): MenuItem | null {
  for (const item of items) {
    if (!item.visible) continue;
    if (item.submenu) {
      const found = findMenuItem(item.submenu.items, input, accelerators);
      if (found) return found;
      continue;
    }
    const accelerator = item.accelerator;
    if (
      item.enabled &&
      typeof accelerator === 'string' &&
      accelerators.has(accelerator) &&
      acceleratorMatchesInput(accelerator, input)
    ) {
      return item;
    }
  }
  return null;
}

export function triggerAggressiveShortcut(input: TShortcutInput): boolean {
  if (!config.getProperty('aggressiveShortcuts')) return false;
  if (!input.control && !input.meta && !input.alt) return false;

  const menu = Menu.getApplicationMenu();
  if (!menu) return false;

  const accelerators = new Set(
    Object.values(getActiveMap().shortcuts)
      .map((shortcut) => shortcut.key)
      .filter((key) => key.trim() !== ''),
  );

  const item = findMenuItem(menu.items, input, accelerators);
  if (!item) return false;

  item.click();
  return true;
}
