import { dialog } from 'electron';
import { filePathToURL } from '@/core';
import type { ICommand } from './types';
import { t } from '~/i18n';

export interface ICommandParams {}

export const TRIGGER = 'tab-open-file';

export const Command: ICommand<ICommandParams> = {
  trigger: TRIGGER,
  name: () => t('commands:tabOpenFile.name'),
  description: () => t('commands:tabOpenFile.description'),
  visible: ({ window }) => !!window,
  async handler({ browser, window }) {
    const result = await dialog.showOpenDialog(window.bw, { properties: ['openFile'] });

    if (result.canceled) {
      return;
    }

    const url = filePathToURL(result.filePaths[0] ?? '');

    if (!url) {
      return;
    }

    await browser.openURL(url, { selectTab: true });
  },
};
