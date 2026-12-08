import { dialog, webContents, type MessageBoxOptions, type WebContents } from 'electron';
import log from 'electron-log';
import type { Browser } from '@/core';
import { t } from '~/i18n';
import type { IWebStoreHost, IWebStoreTarget } from './webstore';

const scopeLog = log.scope('WebStore');

export function createWebStoreHost(
  browser: Pick<Browser, 'getTabByWebContentsId'>,
  allWebContents: () => WebContents[] = () => webContents.getAllWebContents(),
): IWebStoreHost {
  return {
    async confirmUninstall(extension, sender) {
      const options: MessageBoxOptions = {
        type: 'question',
        buttons: [t('common:extensionUninstall.confirm'), t('common:cancel')],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        title: t('common:extensionUninstall.title'),
        message: t('common:extensionUninstall.message', { name: extension.manifest.name }),
        detail: t('common:extensionUninstall.detail'),
      };
      const owner = browser.getTabByWebContentsId(sender.id)?.window.bw;
      const { response } = owner
        ? await dialog.showMessageBox(owner, options)
        : await dialog.showMessageBox(options);
      return response === 0;
    },
    targets() {
      const targets: IWebStoreTarget[] = [];
      for (const contents of allWebContents()) {
        if (contents.isDestroyed()) continue;
        try {
          targets.push({ session: contents.session, frames: contents.mainFrame.framesInSubtree });
        } catch (err) {
          scopeLog.warn(`Could not list frames of web contents ${contents.id}`, err);
        }
      }
      return targets;
    },
  };
}
