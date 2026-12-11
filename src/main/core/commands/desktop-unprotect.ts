import { TDesktopId } from '~/types';
import { ICommand } from './types';
import log from 'electron-log';
import { t } from '~/i18n';

const scopeLog = log.scope('UnprotectDesktopCommand');

export interface ICommandParams {
  desktopId: TDesktopId;
  password: string;
}

export const TRIGGER = 'unprotect-desktop';

export const Command: ICommand<ICommandParams> = {
  trigger: TRIGGER,
  name: () => t('commands:unprotectDesktop.name'),
  description: () => t('commands:unprotectDesktop.description'),
  modal: {
    page: 'desktop-password',
    props: { query: { mode: 'unprotect' } },
  },
  visible: ({ window, desktop }) =>
    window !== null && desktop !== null && desktop.isProtected && !window.isDesktopLocked(desktop),
  async handler({ window, params }) {
    if (!window.removeDesktopPassword(params.desktopId, params.password)) {
      scopeLog.error(`Could not remove the password of desktop ${params.desktopId}`);
    }
  },
};
