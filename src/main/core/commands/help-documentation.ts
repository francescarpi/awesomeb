import { ICommand } from './types';
import { getWebsiteUrl } from '@/utils/website';
import { t } from '~/i18n';

export interface ICommandParams {}

export const TRIGGER = 'open-documentation';

export const Command: ICommand<ICommandParams> = {
  trigger: TRIGGER,
  name: () => t('commands:openDocumentation.name'),
  description: () => t('commands:openDocumentation.description'),
  async handler({ browser, window }) {
    await browser.openURL(getWebsiteUrl(), { selectTab: true, window });
  },
};
