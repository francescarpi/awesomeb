import { describe, expect, test } from 'vitest';
import { acceleratorMatchesInput, type TShortcutInput } from './aggressive';

function input(overrides: Partial<TShortcutInput>): TShortcutInput {
  return {
    key: '',
    code: '',
    shift: false,
    control: false,
    alt: false,
    meta: false,
    ...overrides,
  };
}

describe('acceleratorMatchesInput', () => {
  test('CmdOrCtrl maps to meta on macOS and control elsewhere', () => {
    const mac = input({ key: 't', code: 'KeyT', meta: true });
    const win = input({ key: 't', code: 'KeyT', control: true });
    expect(acceleratorMatchesInput('CmdOrCtrl+T', mac, true)).toBe(true);
    expect(acceleratorMatchesInput('CmdOrCtrl+T', win, true)).toBe(false);
    expect(acceleratorMatchesInput('CmdOrCtrl+T', win, false)).toBe(true);
    expect(acceleratorMatchesInput('CmdOrCtrl+T', mac, false)).toBe(false);
  });

  test('modifiers must match exactly', () => {
    expect(
      acceleratorMatchesInput(
        'CmdOrCtrl+T',
        input({ key: 'T', code: 'KeyT', meta: true, shift: true }),
        true,
      ),
    ).toBe(false);
    expect(
      acceleratorMatchesInput(
        'Shift+CmdOrCtrl+T',
        input({ key: 'T', code: 'KeyT', meta: true, shift: true }),
        true,
      ),
    ).toBe(true);
    expect(
      acceleratorMatchesInput(
        'CmdOrCtrl+T',
        input({ key: 't', code: 'KeyT', meta: true, alt: true }),
        true,
      ),
    ).toBe(false);
  });

  test('shifted digits and brackets fall back to the physical key', () => {
    expect(
      acceleratorMatchesInput(
        'Shift+CmdOrCtrl+1',
        input({ key: '!', code: 'Digit1', meta: true, shift: true }),
        true,
      ),
    ).toBe(true);
    expect(
      acceleratorMatchesInput(
        'Shift+CmdOrCtrl+]',
        input({ key: '}', code: 'BracketRight', meta: true, shift: true }),
        true,
      ),
    ).toBe(true);
  });

  test('alt combinations fall back to the physical key', () => {
    expect(
      acceleratorMatchesInput(
        'CmdOrCtrl+Alt+[',
        input({ key: '“', code: 'BracketLeft', meta: true, alt: true }),
        true,
      ),
    ).toBe(true);
  });

  test('unmodified keys do not use the physical key fallback', () => {
    expect(
      acceleratorMatchesInput(
        'CmdOrCtrl+;',
        input({ key: 'ñ', code: 'Semicolon', meta: true }),
        true,
      ),
    ).toBe(false);
  });

  test('Plus matches the plus character with or without shift', () => {
    expect(
      acceleratorMatchesInput(
        'CmdOrCtrl+Plus',
        input({ key: '+', code: 'Equal', meta: true, shift: true }),
        true,
      ),
    ).toBe(true);
    expect(
      acceleratorMatchesInput(
        'CmdOrCtrl+Plus',
        input({ key: '+', code: 'BracketRight', meta: true }),
        true,
      ),
    ).toBe(true);
  });

  test('named keys use their aliases', () => {
    expect(
      acceleratorMatchesInput(
        'CmdOrCtrl+Left',
        input({ key: 'ArrowLeft', code: 'ArrowLeft', meta: true }),
        true,
      ),
    ).toBe(true);
    expect(
      acceleratorMatchesInput(
        'Control+Tab',
        input({ key: 'Tab', code: 'Tab', control: true }),
        true,
      ),
    ).toBe(true);
  });

  test('ISO key is matched by its character', () => {
    expect(
      acceleratorMatchesInput(
        'CmdOrCtrl+<',
        input({ key: '<', code: 'IntlBackslash', meta: true }),
        true,
      ),
    ).toBe(true);
  });

  test('unknown modifiers never match', () => {
    expect(
      acceleratorMatchesInput('Hyper+T', input({ key: 't', code: 'KeyT', meta: true }), true),
    ).toBe(false);
  });
});
