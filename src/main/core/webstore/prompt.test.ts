import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import { describe, expect, test, vi } from 'vitest';
import {
  InstallPrompts,
  buildInstallPrompt,
  installDisplayName,
  installIconUrl,
  type IPromptSender,
  type IPromptWindow,
} from './prompt';
import type { IWebStoreInstallPrompt } from '~/types';

const ID = 'abcdefghijklmnopabcdefghijklmnop';
const translate = (key: string, params?: Record<string, unknown>) =>
  params ? `${key}${JSON.stringify(params)}` : key;

describe('installDisplayName', () => {
  test('prefers the localized name sent by the store', () => {
    expect(installDisplayName({ name: '__MSG_appName__' }, '  Vimium  ', ID)).toBe('Vimium');
  });

  test('uses a literal manifest name', () => {
    expect(installDisplayName({ name: 'uBlock Origin' }, undefined, ID)).toBe('uBlock Origin');
  });

  test.each([
    [{ name: '__MSG_extName__' }, '__MSG_extName__'],
    [{ name: '__MSG_extName__' }, ''],
    [{}, 42],
    [{ name: '   ' }, null],
  ])('falls back to the id for %j / %j', (manifest, localizedName) => {
    expect(installDisplayName(manifest, localizedName, ID)).toBe(ID);
  });

  test('caps very long names', () => {
    expect(installDisplayName({ name: 'x'.repeat(500) }, undefined, ID)).toHaveLength(128);
  });
});

describe('installIconUrl', () => {
  test.each(['https://lh3.googleusercontent.com/abc=s128', 'https://ssl.gstatic.com/icon.png'])(
    'accepts %s',
    (url) => {
      expect(installIconUrl(url)).toBe(url);
    },
  );

  test.each([
    'http://lh3.googleusercontent.com/abc',
    'https://evil.test/icon.png',
    'https://googleusercontent.com.evil.test/x',
    'javascript:alert(1)',
    'not a url',
    42,
    undefined,
    `https://lh3.googleusercontent.com/${'a'.repeat(3000)}`,
  ])('rejects %s', (url) => {
    expect(installIconUrl(url)).toBeNull();
  });

  test.each([
    ['suffix of another domain', 'https://lh3.googleusercontent.com.evil.com/x'],
    ['lookalike suffix', 'https://evilgoogleusercontent.com/x'],
    ['backslash userinfo', 'https://evil.com\\@lh3.googleusercontent.com/x'],
    ['userinfo before trusted host', 'https://lh3.googleusercontent.com@evil.com/x'],
    ['userinfo on trusted host', 'https://user:pw@lh3.googleusercontent.com/x'],
    ['fragment', 'https://evil.com#.googleusercontent.com'],
    ['query', 'https://evil.com?.googleusercontent.com'],
    ['javascript scheme', 'javascript://lh3.googleusercontent.com/%0aalert(1)'],
    ['data scheme', 'data:image/png;base64,AAAA'],
    ['http scheme', 'http://lh3.googleusercontent.com/x'],
    ['trailing dot', 'https://lh3.googleusercontent.com./x'],
    ['explicit port', 'https://lh3.googleusercontent.com:8443/x'],
  ])('host table rejects %s', (_name, url) => {
    expect(installIconUrl(url)).toBeNull();
  });

  test('normalises an uppercase trusted host', () => {
    expect(installIconUrl('https://LH3.GoogleUserContent.COM/Icon=s128')).toBe(
      'https://lh3.googleusercontent.com/Icon=s128',
    );
  });
});

describe('webstoreInstall translations', () => {
  function keysAndPlaceholders(locale: string): Record<string, string[]> {
    const pages = JSON.parse(
      fs.readFileSync(path.resolve('src/shared/i18n/locales', locale, 'pages.json'), 'utf-8'),
    );
    const out: Record<string, string[]> = {};
    const walk = (value: unknown, prefix: string) => {
      if (typeof value === 'string') {
        out[prefix] = [...value.matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1]).sort();
        return;
      }
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        walk(child, `${prefix}.${key}`);
      }
    };
    walk(pages.webstoreInstall, 'webstoreInstall');
    return out;
  }

  test.each(['es', 'ca'])('%s has the same keys and placeholders as en', (locale) => {
    const en = keysAndPlaceholders('en');
    expect(Object.keys(en).length).toBeGreaterThan(0);
    expect(keysAndPlaceholders(locale)).toEqual(en);
  });
});

describe('buildInstallPrompt', () => {
  test('translates required and optional permissions', () => {
    expect(
      buildInstallPrompt(
        {
          id: ID,
          manifest: {
            name: 'Vimium',
            host_permissions: ['<all_urls>'],
            permissions: ['history'],
            optional_permissions: ['downloads'],
          },
          localizedName: 'Vimium',
          iconUrl: 'https://lh3.googleusercontent.com/icon',
        },
        translate,
      ),
    ).toEqual<IWebStoreInstallPrompt>({
      id: ID,
      name: 'Vimium',
      iconUrl: 'https://lh3.googleusercontent.com/icon',
      permissions: [
        'pages:webstoreInstall.permissions.allHosts',
        'pages:webstoreInstall.permissions.history',
      ],
      optionalPermissions: ['pages:webstoreInstall.permissions.downloads'],
    });
  });

  test('passes message parameters', () => {
    expect(
      buildInstallPrompt(
        { id: ID, manifest: { name: 'X', host_permissions: ['https://example.com/*'] } },
        translate,
      ).permissions,
    ).toEqual(['pages:webstoreInstall.permissions.host{"host":"example.com"}']);
  });

  test('an empty manifest says it needs no special permissions', () => {
    expect(buildInstallPrompt({ id: ID, manifest: {} }, translate)).toEqual({
      id: ID,
      name: ID,
      iconUrl: null,
      permissions: ['pages:webstoreInstall.noPermissions'],
      optionalPermissions: [],
    });
  });
});

function makeSender(id = 7): IPromptSender & EventEmitter & { destroyed: boolean } {
  return Object.assign(new EventEmitter(), {
    id,
    destroyed: false,
    isDestroyed() {
      return this.destroyed;
    },
  });
}

function makeWindow(id = 1) {
  let nextWcId = 100;
  let current: { wcId: number; bw: EventEmitter } | null = null;
  const window = {
    id,
    modal: {
      open: vi.fn((_page: string, _props?: { query?: Record<string, string> }) => {
        const previous = current;
        current = null;
        previous?.bw.emit('closed');
        current = { wcId: nextWcId++, bw: new EventEmitter() };
        return current;
      }),
      close: vi.fn(() => {
        const closing = current;
        current = null;
        closing?.bw.emit('closed');
      }),
      get id() {
        return current?.wcId ?? null;
      },
    },
  };
  return window satisfies IPromptWindow;
}

const PROMPT: IWebStoreInstallPrompt = {
  id: ID,
  name: 'Sample',
  iconUrl: null,
  permissions: ['p'],
  optionalPermissions: [],
};

describe('InstallPrompts', () => {
  test('opens the install modal in the window and resolves with the answer', async () => {
    const prompts = new InstallPrompts();
    const window = makeWindow();
    const sender = makeSender();

    const answer = prompts.request(window, PROMPT, sender);

    expect(window.modal.open).toHaveBeenCalledWith('webstore-install', {});
    expect(prompts.get(window.id, 100)).toEqual(PROMPT);
    expect(prompts.respond(window.id, 100, true)).toBe(true);
    await expect(answer).resolves.toBe(true);
    expect(window.modal.close).toHaveBeenCalledTimes(1);
    expect(prompts.get(window.id, 100)).toBeNull();
    expect(sender.listenerCount('destroyed')).toBe(0);
  });

  test('a declined prompt resolves false', async () => {
    const prompts = new InstallPrompts();
    const window = makeWindow();
    const answer = prompts.request(window, PROMPT, makeSender());
    prompts.respond(window.id, 100, false);
    await expect(answer).resolves.toBe(false);
  });

  test('only the modal that was opened can read or answer', async () => {
    const prompts = new InstallPrompts();
    const window = makeWindow();
    const answer = prompts.request(window, PROMPT, makeSender());

    expect(prompts.get(window.id, 999)).toBeNull();
    expect(prompts.get(2, 100)).toBeNull();
    expect(prompts.respond(window.id, 999, true)).toBe(false);
    expect(prompts.respond(2, 100, true)).toBe(false);

    prompts.respond(window.id, 100, false);
    await expect(answer).resolves.toBe(false);
  });

  test('closing the modal cancels', async () => {
    const prompts = new InstallPrompts();
    const window = makeWindow();
    const answer = prompts.request(window, PROMPT, makeSender());
    window.modal.close();
    await expect(answer).resolves.toBe(false);
    expect(prompts.respond(window.id, 100, true)).toBe(false);
  });

  test('another modal replacing it cancels', async () => {
    const prompts = new InstallPrompts();
    const window = makeWindow();
    const answer = prompts.request(window, PROMPT, makeSender());
    window.modal.open('other-page');
    await expect(answer).resolves.toBe(false);
    expect(window.modal.id).toBe(101);
  });

  test('a main-frame navigation of the requesting tab cancels and closes the modal', async () => {
    const prompts = new InstallPrompts();
    const window = makeWindow();
    const sender = makeSender();
    const answer = prompts.request(window, PROMPT, sender);
    sender.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
    await expect(answer).resolves.toBe(false);
    expect(window.modal.id).toBeNull();
    expect(sender.listenerCount('did-start-navigation')).toBe(0);
    expect(sender.listenerCount('destroyed')).toBe(0);
  });

  test.each([
    ['same-document', { isMainFrame: true, isSameDocument: true }],
    ['subframe', { isMainFrame: false, isSameDocument: false }],
  ])('a %s navigation keeps the prompt open', async (_name, details) => {
    const prompts = new InstallPrompts();
    const window = makeWindow();
    const sender = makeSender();
    const answer = prompts.request(window, PROMPT, sender);
    sender.emit('did-start-navigation', details);
    expect(prompts.respond(window.id, 100, true)).toBe(true);
    await expect(answer).resolves.toBe(true);
    expect(sender.listenerCount('did-start-navigation')).toBe(0);
  });

  test('destroying the requesting tab cancels and closes the modal', async () => {
    const prompts = new InstallPrompts();
    const window = makeWindow();
    const sender = makeSender();
    const answer = prompts.request(window, PROMPT, sender);
    sender.emit('destroyed');
    await expect(answer).resolves.toBe(false);
    expect(window.modal.close).toHaveBeenCalledTimes(1);
    expect(window.modal.id).toBeNull();
  });

  test('does not close a modal that is no longer its own', async () => {
    const prompts = new InstallPrompts();
    const window = makeWindow();
    const sender = makeSender();
    const answer = prompts.request(window, PROMPT, sender);
    window.modal.open('other-page');
    await answer;
    sender.emit('destroyed');
    expect(window.modal.close).not.toHaveBeenCalled();
    expect(window.modal.id).toBe(101);
  });

  test('a new prompt in the same window cancels the previous one', async () => {
    const prompts = new InstallPrompts();
    const window = makeWindow();
    const first = prompts.request(window, PROMPT, makeSender(7));
    const second = prompts.request(window, { ...PROMPT, name: 'Second' }, makeSender(8));

    await expect(first).resolves.toBe(false);
    expect(prompts.get(window.id, 100)).toBeNull();
    expect(prompts.get(window.id, 101)).toMatchObject({ name: 'Second' });
    prompts.respond(window.id, 101, true);
    await expect(second).resolves.toBe(true);
  });

  test('a destroyed sender is cancelled without opening a modal', async () => {
    const prompts = new InstallPrompts();
    const window = makeWindow();
    const sender = makeSender();
    sender.destroyed = true;
    await expect(prompts.request(window, PROMPT, sender)).resolves.toBe(false);
    expect(window.modal.open).not.toHaveBeenCalled();
  });

  test('a failure opening the modal cancels', async () => {
    const prompts = new InstallPrompts();
    const window = makeWindow();
    window.modal.open.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    const sender = makeSender();
    await expect(prompts.request(window, PROMPT, sender)).resolves.toBe(false);
    expect(sender.listenerCount('destroyed')).toBe(0);
  });
});
