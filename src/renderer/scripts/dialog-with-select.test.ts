import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { dialogWithSelect } from './dialog-with-select';

describe('dialogWithSelect', () => {
  beforeEach(() => {
    vi.stubGlobal('abI18n', { t: async () => ({ ok: 'OK', cancel: 'Cancel' }) });
    Object.defineProperty(document.defaultView!.HTMLDialogElement.prototype, 'showModal', {
      value: vi.fn(),
      configurable: true,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.querySelectorAll('dialog').forEach((dialog) => dialog.remove());
  });

  test('shows option labels as text instead of markup', async () => {
    await dialogWithSelect('Move to', [
      { value: 'a" onfocus="x', label: '<img src=x onerror=alert(1)>' },
    ]);

    const option = document.querySelector('dialog option') as HTMLOptionElement;
    expect(option.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(option.value).toBe('a" onfocus="x');
    expect(document.querySelector('dialog img')).toBeNull();
    expect(option.getAttributeNames()).toEqual(['value']);
  });
});
