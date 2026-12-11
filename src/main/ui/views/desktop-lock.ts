import { TWindowId } from '~/types';
import { Window } from '@/core';
import { UIPageView, type IViewBoundsOptions } from '../view';

export class DesktopLock extends UIPageView {
  constructor(winId: TWindowId) {
    super('desktop-lock', {
      query: { winId: winId.toString() },
      visible: false,
    });
  }

  checkVisibility(window: Window) {
    const locked = window.isSelectedDesktopLocked;

    if (locked && !this.visible) {
      window.moveViewToTop(this.viewId);
      this.setVisible(true);
      this.focus();
      return;
    }

    if (!locked && this.visible) {
      this.setVisible(false);
    }
  }

  refreshBounds(window: Window, _options?: IViewBoundsOptions) {
    const windowBounds = window.bounds;

    this.webContentsView.setBounds({
      x: 0,
      y: 0,
      width: windowBounds.width,
      height: windowBounds.height,
    });
  }
}
