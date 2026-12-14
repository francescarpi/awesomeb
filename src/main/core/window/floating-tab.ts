import { UIPageView, type IViewBoundsOptions } from '@/ui';
import type { Window } from './window';

export const FLOATING_TAB_VIEW_ID = 'floating-tab';

export class FloatingTabFrame extends UIPageView {
  constructor(winId: number) {
    super(FLOATING_TAB_VIEW_ID, {
      query: { winId: winId.toString() },
      page: 'floating-tab',
      visible: false,
    });
  }

  checkVisibility(window: Window) {
    this.setVisible(window.floatingTabShown !== null);
  }

  refreshBounds(window: Window, options?: IViewBoundsOptions) {
    this.setBounds(window.floatingFrameBounds, options);
  }
}
