import { pathToFileURL } from 'node:url';
import { dialog } from 'electron';
import type { ICommand } from './types';
import { t } from '~/i18n';

export interface ICommandParams {}

export const TRIGGER = 'tab-open-file';

export const Command: ICommand<ICommandParams> = {
  trigger: TRIGGER,
  name: () => t('commands:tabOpenFile.name'),
  description: () => t('commands:tabOpenFile.description'),
  visible: ({ window }) => !!window,
  async handler({ browser, window, tab }) {
    const partitionId = tab?.partition.id;
    const result = await dialog.showOpenDialog(window.bw, { properties: ['openFile'] });

    if (result.canceled) {
      return;
    }

    const [filePath] = result.filePaths;

    if (!filePath) {
      return;
    }

    await browser.openURL(pathToFileURL(filePath).toString(), {
      partitionId,
      selectTab: true,
    });
  },
};
