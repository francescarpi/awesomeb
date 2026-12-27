import { ICommand } from './types';
import { t } from '~/i18n';

export interface ICommandParams {}

export const TRIGGER = 'toggle-bookmarks-bar';

export const Command: ICommand<ICommandParams> = {
  trigger: TRIGGER,
  name: () => t('commands:toggleBookmarksBar.name'),
  description: () => t('commands:toggleBookmarksBar.description'),
  visible: ({ window }) => !!window,
  async handler({ browser }) {
    browser.toggleBookmarksBar();
  },
};
