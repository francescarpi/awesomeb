import { TDesktopId } from '~/types';
import { ICommand } from './types';
import log from 'electron-log';
import { t } from '~/i18n';

const scopeLog = log.scope('ProtectDesktopCommand');

export interface ICommandParams {
  desktopId: TDesktopId;
  password: string;
}

export const TRIGGER = 'protect-desktop';

export const Command: ICommand<ICommandParams> = {
  trigger: TRIGGER,
  name: () => t('commands:protectDesktop.name'),
  description: () => t('commands:protectDesktop.description'),
  modal: {
    page: 'desktop-password',
    props: { query: { mode: 'protect' } },
  },
  visible: ({ desktop }) => desktop !== null && !desktop.isProtected,
  async handler({ window, params }) {
    if (!window.setDesktopPassword(params.desktopId, params.password)) {
      scopeLog.error(`Could not protect desktop ${params.desktopId}`);
    }
  },
};
