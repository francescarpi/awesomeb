import type { Browser } from '@/core';
import { config } from '@/core/config';
import { isRemoteDebuggingEnabled } from '@/core/automation/remote-debugging';
import { getRepoUrl } from '@/paths';

export const STAR_REQUEST_PAGE = 'star-request';
export const STAR_REQUEST_DELAY = 1500;

export function scheduleStarRequest(browser: Browser): void {
  if (config.getProperty('starRequestSeen') || isRemoteDebuggingEnabled()) {
    return;
  }

  const window = browser.lastActiveWindow;
  const repoUrl = getRepoUrl();
  if (!window || !repoUrl) {
    return;
  }

  const open = () => {
    setTimeout(() => {
      if (window.bw.isDestroyed() || window.modal.isOpen) {
        return;
      }
      window.openModal(STAR_REQUEST_PAGE, { query: { repoUrl } });
    }, STAR_REQUEST_DELAY);
  };

  if (window.bw.isVisible()) {
    open();
  } else {
    window.bw.once('show', open);
  }
}
