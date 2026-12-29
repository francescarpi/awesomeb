import type { Browser, Window } from '@/core';
import { config } from '@/core/config';
import { getRepoUrl } from '@/paths';
import { createHandler, modalChecker, windowChecker } from '@/utils';
import { STAR_REQUEST_PAGE } from './star-request';

export function setupStarRequestIPC(browser: Browser) {
  //--------------------------------------------------------------------------------------
  createHandler<{ win: Window; openRepo: boolean }>(
    'star-request:close',
    'on',
    browser,
    [windowChecker, modalChecker],
    async ({ win, openRepo }) => {
      if (win.modal.modal?.page !== STAR_REQUEST_PAGE) {
        return;
      }

      config.set('starRequestSeen', true);
      win.modal.close();

      if (openRepo) {
        await browser.openURL(getRepoUrl(), { selectTab: true, window: win });
      }
    },
  );
}
