import { UIPageView, type IViewBoundsOptions } from '@/ui';
import type { TSafeBrowsingThreat } from '~/types';
import { Tab } from './tab';
import { Window } from '@/core';

export class SafeBrowsingWarning extends UIPageView {
  constructor(
    private readonly tab: Tab,
    public readonly url: string,
    public readonly threat: TSafeBrowsingThreat,
  ) {
    super(`tab-${tab.id}#safe-browsing-warning`, {
      query: {
        tabId: tab.id.toString(),
        url,
        threat,
      },
      page: 'tab-safe-browsing-warning',
    });
  }

  checkVisibility(window: Window) {
    const selectedTab = window.visibleSelectedTab;
    this.setVisible(selectedTab !== null && selectedTab.tab.id === this.tab.id);
  }

  refreshBounds(_window: Window, options?: IViewBoundsOptions) {
    const tabBounds = this.tab.targetBounds;

    this.setBounds(
      {
        x: tabBounds.x,
        y: tabBounds.y,
        width: tabBounds.width,
        height: tabBounds.height,
      },
      options,
    );
  }
}
