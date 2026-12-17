import { TTabId } from '~/types';
import { ICommand } from './types';
import { getTab } from './helpers';
import log from 'electron-log';
import { t } from '~/i18n';

const scopeLog = log.scope('GoToHistoryEntryCommand');

export interface ICommandParams {
  tabId?: TTabId;
  index: number;
}

export const TRIGGER = 'go-to-history-entry';

export const Command: ICommand<ICommandParams> = {
  trigger: TRIGGER,
  name: () => t('commands:goToHistoryEntry.name'),
  description: () => t('commands:goToHistoryEntry.description'),
  visible: () => false,
  async handler({ browser, tab, params }) {
    const targetTab = getTab(browser, tab, params.tabId);
    if (!targetTab) {
      scopeLog.warn('No tab available');
      return;
    }

    targetTab.clearFailLoad();
    targetTab.cleanCertificateError();
    targetTab.goToHistoryIndex(params.index);
  },
};
