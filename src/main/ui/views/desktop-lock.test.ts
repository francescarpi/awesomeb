import { expect, test, describe, beforeEach, vi } from 'vitest';
import { Browser, partitions, Window } from '@/core';
import { DesktopLock } from './desktop-lock';

describe('DesktopLock view', () => {
  let browser: Browser;
  let window: Window;
  let view: DesktopLock;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    window = browser.createWindow(1);
    window.createDefaultDesktops();
    window.getDesktop(3)!.setPassword('s3cret');
    view = window.getView<DesktopLock>('desktop-lock')!;
  });

  function mockVisible(visible: boolean) {
    vi.spyOn(view, 'visible', 'get').mockReturnValue(visible);
    return vi.spyOn(view, 'setVisible');
  }

  test('is registered in every window', () => {
    expect(view).toBeInstanceOf(DesktopLock);
  });

  test('shows on top and takes focus when the selected desktop is locked', () => {
    window.selectDesktop(3);
    const setVisible = mockVisible(false);
    const moveViewToTop = vi.spyOn(window, 'moveViewToTop');
    const focus = vi.spyOn(view, 'focus');

    view.checkVisibility(window);

    expect(moveViewToTop).toHaveBeenCalledWith('desktop-lock');
    expect(setVisible).toHaveBeenCalledWith(true);
    expect(focus).toHaveBeenCalled();
  });

  test('does not move to top again while already visible', () => {
    window.selectDesktop(3);
    const setVisible = mockVisible(true);
    const moveViewToTop = vi.spyOn(window, 'moveViewToTop');

    view.checkVisibility(window);

    expect(moveViewToTop).not.toHaveBeenCalled();
    expect(setVisible).not.toHaveBeenCalled();
  });

  test('hides when the selected desktop is unlocked', () => {
    window.selectDesktop(3);
    window.unlockSelectedDesktop('s3cret');
    const setVisible = mockVisible(true);

    view.checkVisibility(window);

    expect(setVisible).toHaveBeenCalledWith(false);
  });

  test('stays hidden on unprotected desktops', () => {
    const setVisible = mockVisible(false);

    view.checkVisibility(window);

    expect(setVisible).not.toHaveBeenCalled();
  });

  test('covers the whole window', () => {
    view.refreshBounds(window);

    const { width, height } = window.bounds;
    expect(view.bounds).toEqual({ x: 0, y: 0, width, height });
  });
});
