import { ICommand } from './types';
import { getWebsiteUrl } from '@/utils/website';
import { t } from '~/i18n';

export interface ICommandParams {
  version?: string;
}

export const TRIGGER = 'open-changelog';

export const Command: ICommand<ICommandParams | undefined> = {
  trigger: TRIGGER,
  name: () => t('commands:openChangelog.name'),
  description: () => t('commands:openChangelog.description'),
  async handler({ browser, window, params }) {
    const version = /^\d+\.\d+\.\d+/.exec(params?.version ?? '')?.[0];
    const url = getWebsiteUrl('changelog/');
    await browser.openURL(version ? `${url}#${version}` : url, { selectTab: true, window });
  },
};
