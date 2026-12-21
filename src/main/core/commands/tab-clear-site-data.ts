import { TTabId } from '~/types';
import { ICommand } from './types';
import { getTab } from './helpers';
import { clearSiteData, siteDataOrigin } from '@/core/tab/helpers';
import log from 'electron-log';
import { t } from '~/i18n';

const scopeLog = log.scope('ClearSiteDataCommand');

export interface ICommandParams {
  tabId?: TTabId;
}

export const TRIGGER = 'clear-site-data';

export const Command: ICommand<ICommandParams> = {
  trigger: TRIGGER,
  name: () => t('commands:clearSiteData.name'),
  description: () => t('commands:clearSiteData.description'),
  visible: ({ tab }) => !!tab && !tab.isInternal && !!siteDataOrigin(tab.url),
  modal: {
    page: 'clear-site-data',
  },
  async handler({ browser, tab, params }) {
    const target = getTab(browser, tab, params?.tabId);
    if (!target || target.isInternal) {
      scopeLog.warn('No web tab available');
      return;
    }

    try {
      const cleared = await clearSiteData(target.partition.ses, target.url);
      if (!cleared) {
        scopeLog.warn(`Tab ${target.id} has no web origin`);
        return;
      }
    } catch (error) {
      scopeLog.error(`Error clearing site data for tab ${target.id}:`, error);
      return;
    }

    if (!target.suspended) {
      target.reload();
    }
  },
};
