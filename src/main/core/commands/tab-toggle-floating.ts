import { ICommand } from './types';
import { TTabId } from '~/types';
import log from 'electron-log';
import { getTab } from './helpers';
import { t } from '~/i18n';

const scopeLog = log.scope('ToggleFloatingTabCommand');

export interface ICommandParams {
  tabId?: TTabId;
}

export const TRIGGER = 'toggle-floating-tab';

export const Command: ICommand<ICommandParams> = {
  trigger: TRIGGER,
  name: () => t('commands:toggleFloatingTab.name'),
  description: () => t('commands:toggleFloatingTab.description'),
  visible: ({ tab }) => !!tab && !tab.suspended,
  async handler({ tab, browser, params }) {
    const targetTab = getTab(browser, tab, params?.tabId);
    if (!targetTab) {
      scopeLog.warn('No tab available');
      return;
    }

    const data = browser.getTab(targetTab.id);
    if (!data) {
      return;
    }

    if (data.window.isFloatingTab(targetTab.id)) {
      data.window.setFloatingTab(null);
      return;
    }

    data.window.setFloatingTab(targetTab.id);
  },
};
