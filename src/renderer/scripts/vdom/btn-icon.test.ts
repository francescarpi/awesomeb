import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { btnIcon } from './btn-icon';
import { diff, patch, render } from './vdom';

describe('btnIcon hold', () => {
  const onClick = vi.fn();
  const onHold = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function build(disabled = false) {
    return btnIcon('<svg></svg>', { onClick, onHold, disabled });
  }

  function fire(el: HTMLElement, type: string, button = 0) {
    el.dispatchEvent(new document.defaultView!.MouseEvent(type, { bubbles: true, button }));
  }

  test('a short press only clicks', () => {
    const el = render(build()) as HTMLElement;
    fire(el, 'pointerdown');
    vi.advanceTimersByTime(200);
    fire(el, 'pointerup');
    fire(el, 'click');
    vi.advanceTimersByTime(1000);

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onHold).not.toHaveBeenCalled();
  });

  test('a long press holds and swallows the click that follows', () => {
    const el = render(build()) as HTMLElement;
    fire(el, 'pointerdown');
    vi.advanceTimersByTime(500);
    expect(onHold).toHaveBeenCalledWith(el);

    fire(el, 'pointerup');
    fire(el, 'click');
    expect(onClick).not.toHaveBeenCalled();
  });

  test('clicks again after a hold whose click never arrived', () => {
    const el = render(build()) as HTMLElement;
    fire(el, 'pointerdown');
    vi.advanceTimersByTime(500);

    fire(el, 'pointerdown');
    fire(el, 'pointerup');
    fire(el, 'click');
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  test('swallows the click when the button is rendered again during the hold', () => {
    const before = build();
    const el = render(before) as HTMLElement;
    fire(el, 'pointerdown');
    vi.advanceTimersByTime(500);
    patch(el, diff(before, build()));

    fire(el, 'pointerup');
    fire(el, 'click');
    expect(onHold).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });

  test('leaving the button cancels the hold', () => {
    const el = render(build()) as HTMLElement;
    fire(el, 'pointerdown');
    fire(el, 'pointerleave');
    vi.advanceTimersByTime(1000);
    expect(onHold).not.toHaveBeenCalled();
  });

  test('ignores disabled buttons and secondary mouse buttons', () => {
    fire(render(build(true)) as HTMLElement, 'pointerdown');
    fire(render(build()) as HTMLElement, 'pointerdown', 2);
    vi.advanceTimersByTime(1000);
    expect(onHold).not.toHaveBeenCalled();
  });
});
