import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest';
import { initSplitResizers, updateSplitResizers } from './split.resize';
import type { ISplitDivider } from '~/types';

const view = document.defaultView!;

function pointerEvent(
  type: string,
  init: { clientX?: number; clientY?: number; buttons?: number; button?: number },
) {
  const event = new view.MouseEvent(type, {
    bubbles: true,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    buttons: init.buttons ?? 0,
    button: init.button ?? 0,
  });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  return event;
}

const primary: ISplitDivider = {
  id: 'primary',
  orientation: 'vertical',
  bounds: { x: 596, y: 50, width: 8, height: 400 },
  start: 100,
  length: 1000,
};

const secondary: ISplitDivider = {
  id: 'secondary',
  orientation: 'horizontal',
  bounds: { x: 100, y: 446, width: 1000, height: 8 },
  start: 50,
  length: 800,
};

describe('split resizers', () => {
  const resizeSplit = vi.fn();
  const resetSplitSize = vi.fn();
  let primaryEl: HTMLDivElement;
  let secondaryEl: HTMLDivElement;

  function mockCapture(el: HTMLDivElement) {
    let captured = false;
    el.setPointerCapture = () => {
      captured = true;
    };
    el.releasePointerCapture = () => {
      captured = false;
    };
    el.hasPointerCapture = () => captured;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', view);
    vi.stubGlobal('abWindow', { resizeSplit, resetSplitSize });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) =>
      setTimeout(() => cb(0), 16),
    );
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
    document.body.innerHTML = `
      <div id="split-resizer-primary" class="split-resizer hidden"></div>
      <div id="split-resizer-secondary" class="split-resizer hidden"></div>
    `;
    primaryEl = document.getElementById('split-resizer-primary') as HTMLDivElement;
    secondaryEl = document.getElementById('split-resizer-secondary') as HTMLDivElement;
    mockCapture(primaryEl);
    mockCapture(secondaryEl);
    initSplitResizers(1);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resizeSplit.mockReset();
    resetSplitSize.mockReset();
    updateSplitResizers([]);
    document.body.innerHTML = '';
  });

  test('positions and shows only the reported dividers', () => {
    updateSplitResizers([primary]);

    expect(primaryEl.classList.contains('hidden')).toBe(false);
    expect(primaryEl.dataset.orientation).toBe('vertical');
    expect(primaryEl.style.left).toBe('596px');
    expect(primaryEl.style.top).toBe('50px');
    expect(primaryEl.style.width).toBe('8px');
    expect(primaryEl.style.height).toBe('400px');
    expect(secondaryEl.classList.contains('hidden')).toBe(true);

    updateSplitResizers([]);
    expect(primaryEl.classList.contains('hidden')).toBe(true);
  });

  test('converts a vertical drag into a percentage of the area width', () => {
    updateSplitResizers([primary, secondary]);

    primaryEl.dispatchEvent(pointerEvent('pointerdown', { clientX: 602, buttons: 1 }));
    primaryEl.dispatchEvent(pointerEvent('pointermove', { clientX: 402, buttons: 1 }));
    vi.advanceTimersByTime(16);

    expect(resizeSplit).toHaveBeenCalledWith(1, 'primary', 30);
    expect(document.documentElement.classList.contains('split-resizing-col')).toBe(true);

    primaryEl.dispatchEvent(pointerEvent('pointerup', {}));
    expect(document.documentElement.classList.contains('split-resizing-col')).toBe(false);
  });

  test('converts a horizontal drag into a percentage of the area height', () => {
    updateSplitResizers([primary, secondary]);

    secondaryEl.dispatchEvent(pointerEvent('pointerdown', { clientY: 450, buttons: 1 }));
    secondaryEl.dispatchEvent(pointerEvent('pointermove', { clientY: 650, buttons: 1 }));
    vi.advanceTimersByTime(16);

    expect(resizeSplit).toHaveBeenCalledWith(1, 'secondary', 75);
    expect(document.documentElement.classList.contains('split-resizing-row')).toBe(true);

    secondaryEl.dispatchEvent(pointerEvent('pointerup', {}));
  });

  test('ignores drags when the divider is not visible', () => {
    primaryEl.dispatchEvent(pointerEvent('pointerdown', { clientX: 602, buttons: 1 }));
    primaryEl.dispatchEvent(pointerEvent('pointermove', { clientX: 402, buttons: 1 }));
    vi.advanceTimersByTime(16);

    expect(resizeSplit).not.toHaveBeenCalled();
  });

  test('resets the size on double click', () => {
    updateSplitResizers([primary]);
    primaryEl.dispatchEvent(new view.MouseEvent('dblclick', { bubbles: true }));

    expect(resetSplitSize).toHaveBeenCalledWith(1, 'primary');
  });
});
