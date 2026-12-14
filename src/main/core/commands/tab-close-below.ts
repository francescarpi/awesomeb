import { TTabId } from '~/types';
import { ICommand } from './types';
import log from 'electron-log';
import { getTab } from './helpers';
import { t } from '~/i18n';

const scopeLog = log.scope('CloseTabsBelowCommand');

export interface ICommandParams {
  tabId?: TTabId;
}

export const TRIGGER = 'close-tabs-below';

export const Command: ICommand<ICommandParams> = {
  trigger: TRIGGER,
  name: () => t('commands:closeTabsBelow.name'),
  description: () => t('commands:closeTabsBelow.description'),
  visible: ({ tab }) => !!tab,
  async handler({ browser, window, tab, params }) {
    const tabToClose = getTab(browser, tab, params?.tabId);
    if (!tabToClose) {
      scopeLog.warn('No tab available to close.');
      return;
    }

    const tabInfo = window.getTab(tabToClose.id)!;
    const tabsBelow = tabInfo.desktop.getTabsBelow(tabToClose.id);

    const promises = tabsBelow.map((tb) => browser.closeTab(tb.tab.id, { emit: false }));
    await Promise.all(promises);

    if (tabInfo.desktop === window.selectedDesktop) {
      window.selectTab(tabToClose.id);
    }

    browser.eventsChannel.emit('window:tab-did-close', window);
  },
};
