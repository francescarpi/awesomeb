import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const send = vi.fn();

vi.mock('electron', () => ({
  contextBridge: {
    executeInMainWorld: ({ func, args }: { func: (...a: unknown[]) => void; args: unknown[] }) =>
      func(...args),
  },
  ipcRenderer: { send: (...args: unknown[]) => send(...args) },
}));

import { iniAnchors } from './anchors';

type TClickListener = (event: Partial<MouseEvent>) => void;

function clickEvent(isTrusted: boolean, href = 'file:///etc/hosts') {
  return {
    isTrusted,
    altKey: true,
    target: { closest: () => ({ href }) } as unknown as EventTarget,
    preventDefault: vi.fn(),
    stopImmediatePropagation: vi.fn(),
    stopPropagation: vi.fn(),
  };
}

describe('iniAnchors', () => {
  let listener: TClickListener;

  beforeEach(() => {
    send.mockClear();
    vi.stubGlobal('document', {
      activeElement: null,
      addEventListener: (_type: string, fn: TClickListener) => {
        listener = fn;
      },
    });
    iniAnchors();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('ignores alt-clicks synthesized by the page', () => {
    const event = clickEvent(false);

    listener(event);

    expect(send).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  test('opens a tab preview on a real alt-click', () => {
    listener(clickEvent(true, 'https://example.com/'));

    expect(send).toHaveBeenCalledWith('tabs:open-tab-preview', { url: 'https://example.com/' });
  });
});
