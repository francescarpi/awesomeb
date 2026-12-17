import { TTabId } from '~/types';
import { ICommand } from './types';
import { getTab } from './helpers';
import log from 'electron-log';
import { t } from '~/i18n';
import { parsePinnedUrl } from '~/utils/pinned-url';

const scopeLog = log.scope('EditPinnedURLCommand');

export interface ICommandParams {
  tabId?: TTabId;
  url: string;
}

export const TRIGGER = 'edit-pinned-url';

export const Command: ICommand<ICommandParams> = {
  trigger: TRIGGER,
  name: () => t('commands:editPinnedUrl.name'),
  description: () => t('commands:editPinnedUrl.description'),
  modal: {
    page: 'edit-pinned-url',
  },
  visible: ({ tab }) => !!tab && !tab.isInternal,
  async handler({ browser, tab, params }) {
    const targetTab = getTab(browser, tab, params?.tabId);
    if (!targetTab || targetTab.isInternal) {
      scopeLog.warn('No tab available');
      return;
    }

    if (params.url.trim() === '') {
      targetTab.setPinnedUrl(null);
      return;
    }

    const url = parsePinnedUrl(params.url);
    if (!url) {
      scopeLog.warn(`Invalid pinned URL for tab ${targetTab.id}`);
      return;
    }

    targetTab.setPinnedUrl(url);
  },
};
