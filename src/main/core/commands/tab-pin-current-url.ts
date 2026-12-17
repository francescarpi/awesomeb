import { TTabId } from '~/types';
import { ICommand } from './types';
import { getTab } from './helpers';
import log from 'electron-log';
import { t } from '~/i18n';
import { parsePinnedUrl } from '~/utils/pinned-url';

const scopeLog = log.scope('PinCurrentURLCommand');

export interface ICommandParams {
  tabId?: TTabId;
}

export const TRIGGER = 'pin-current-url';

export const Command: ICommand<ICommandParams> = {
  trigger: TRIGGER,
  name: () => t('commands:pinCurrentUrl.name'),
  description: () => t('commands:pinCurrentUrl.description'),
  visible: ({ tab }) => !!tab && !tab.isInternal,
  async handler({ browser, tab, params }) {
    const targetTab = getTab(browser, tab, params?.tabId);
    const url = parsePinnedUrl(targetTab?.url);
    if (!targetTab || targetTab.isInternal || !url) {
      scopeLog.warn('No tab with a URL that can be pinned');
      return;
    }

    targetTab.setPinnedUrl(url);
  },
};
